"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Enums, TablesInsert } from "@/lib/supabase/database.types";
import {
  extractDocumentText,
  extractPdfSlides,
  extractPptxSlides,
  type ExtractedSlide,
} from "@/lib/materials/extract";
import { requireTeacher } from "@/lib/teacher";

const BUCKET = "materials";

const registerSchema = z.object({
  unitId: z.uuid(),
  path: z.string().min(1),
  fileName: z.string().min(1).max(200),
  mime: z.string().max(200),
  size: z.number().int().nonnegative(),
  kind: z.enum(["slides", "reading", "worksheet", "rubric", "transcript", "other"]),
});

export type RegisterResult = { ok: true; summary: string } | { ok: false; error: string };

/**
 * Called after the browser uploaded a file straight to Storage (Vercel caps
 * request bodies at a few MB, so files never transit through this function).
 * Downloads it, extracts its text, and records it. Slide decks also fill the
 * per-slide table: a PDF provides page text (and is what the AI will look at),
 * a PPTX provides speaker notes and video links. Both can be uploaded.
 */
export async function registerMaterial(input: z.infer<typeof registerSchema>): Promise<RegisterResult> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Requête invalide." };
  const { unitId, path, fileName, mime, size, kind } = parsed.data;

  const { supabase, user } = await requireTeacher();
  if (!path.startsWith(`${user.id}/${unitId}/`)) return { ok: false, error: "Chemin de fichier invalide." };

  const { data: unit } = await supabase.from("units").select("id, course_id").eq("id", unitId).maybeSingle();
  if (!unit) return { ok: false, error: "Unité introuvable." };

  const { data: blob, error: dlError } = await supabase.storage.from(BUCKET).download(path);
  if (dlError || !blob) return { ok: false, error: "Fichier introuvable après l'envoi." };
  const bytes = new Uint8Array(await blob.arrayBuffer());

  const lower = fileName.toLowerCase();
  const format = lower.endsWith(".pdf") ? "pdf" : lower.endsWith(".pptx") ? "pptx" : "other";

  try {
    if (kind === "slides") {
      if (format === "other") {
        await supabase.storage.from(BUCKET).remove([path]);
        return { ok: false, error: "Le diaporama doit être un PDF ou un PowerPoint (.pptx)." };
      }
      const slides = format === "pdf" ? await extractPdfSlides(bytes) : await extractPptxSlides(bytes);
      if (slides.length === 0) throw new Error("Aucune diapositive trouvée dans ce fichier.");

      const { data: material, error } = await supabase
        .from("materials")
        .insert({
          unit_id: unitId,
          kind,
          title: fileName,
          storage_path: path,
          extracted_text: slides.map((s) => `[${s.number}] ${s.text}`).join("\n\n"),
          metadata: { mime, size, format, page_count: slides.length },
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);

      await mergeSlides(supabase, unitId, material.id, format, slides);
      await removeOlderDecks(supabase, unitId, material.id, format);

      const videos = slides.reduce((n, s) => n + s.videoUrls.length, 0);
      revalidatePath(`/enseignant/unites/${unitId}`);
      return {
        ok: true,
        summary: `${slides.length} diapositives lues${videos ? `, ${videos} vidéo${videos > 1 ? "s" : ""} détectée${videos > 1 ? "s" : ""}` : ""}.`,
      };
    }

    const text = await extractDocumentText(bytes, mime, fileName);
    const { error } = await supabase.from("materials").insert({
      unit_id: unitId,
      kind,
      title: fileName,
      storage_path: path,
      extracted_text: text,
      metadata: { mime, size, format },
    });
    if (error) throw new Error(error.message);
    revalidatePath(`/enseignant/unites/${unitId}`);
    return { ok: true, summary: `Document ajouté (${text.length.toLocaleString("fr")} caractères lus).` };
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([path]);
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Lecture du fichier impossible." };
  }
}

type Client = Awaited<ReturnType<typeof requireTeacher>>["supabase"];

async function mergeSlides(
  supabase: Client,
  unitId: string,
  materialId: string,
  format: "pdf" | "pptx",
  incoming: ExtractedSlide[],
) {
  const { data: existing, error } = await supabase
    .from("slides")
    .select("number, text, notes, video_urls, video_transcript, material_id, materials(metadata)")
    .eq("unit_id", unitId);
  if (error) throw new Error(error.message);

  const byNumber = new Map(existing.map((s) => [s.number, s]));
  const rows: TablesInsert<"slides">[] = incoming.map((s) => {
    const prev = byNumber.get(s.number);
    const prevFromPdf = (prev?.materials?.metadata as { format?: string } | null)?.format === "pdf";
    const videoUrls = [...new Set([...(prev?.video_urls ?? []), ...s.videoUrls])];
    if (format === "pdf") {
      // The PDF is the visual source of truth: it owns text and material_id.
      return {
        unit_id: unitId,
        number: s.number,
        material_id: materialId,
        text: s.text,
        notes: prev?.notes ?? null,
        video_urls: videoUrls,
        video_transcript: prev?.video_transcript ?? null,
      };
    }
    // PPTX: adds notes and video links; keeps PDF text/source when present.
    return {
      unit_id: unitId,
      number: s.number,
      material_id: prevFromPdf ? prev!.material_id : materialId,
      text: prevFromPdf ? prev!.text : s.text,
      notes: s.notes ?? prev?.notes ?? null,
      video_urls: videoUrls,
      video_transcript: prev?.video_transcript ?? null,
    };
  });

  const { error: upsertError } = await supabase.from("slides").upsert(rows, { onConflict: "unit_id,number" });
  if (upsertError) throw new Error(upsertError.message);

  // A new deck that is shorter than the previous one drops the extra slides.
  const { error: trimError } = await supabase
    .from("slides")
    .delete()
    .eq("unit_id", unitId)
    .gt("number", incoming.length);
  if (trimError) throw new Error(trimError.message);
}

/** One deck per format per unit: uploading a new PDF replaces the old PDF. */
async function removeOlderDecks(supabase: Client, unitId: string, keepId: string, format: string) {
  const { data: decks } = await supabase
    .from("materials")
    .select("id, storage_path, metadata")
    .eq("unit_id", unitId)
    .eq("kind", "slides")
    .neq("id", keepId);
  const old = (decks ?? []).filter((d) => (d.metadata as { format?: string } | null)?.format === format);
  if (old.length === 0) return;
  // Slides now point at the new material, so deleting the old row cascades nothing.
  await supabase.from("materials").delete().in("id", old.map((d) => d.id));
  const paths = old.map((d) => d.storage_path).filter((p): p is string => Boolean(p));
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function deleteMaterial(materialId: string, unitId: string) {
  const { supabase } = await requireTeacher();
  const { data: material } = await supabase
    .from("materials")
    .select("id, kind, storage_path")
    .eq("id", materialId)
    .maybeSingle();
  if (!material) return;

  if (material.kind === "slides") {
    // Deleting a deck deletes its slides (and their transcripts) by cascade.
    // If the other format is still there, re-point slides to it instead.
    const { data: other } = await supabase
      .from("materials")
      .select("id")
      .eq("unit_id", unitId)
      .eq("kind", "slides")
      .neq("id", materialId)
      .limit(1)
      .maybeSingle();
    if (other) {
      await supabase.from("slides").update({ material_id: other.id }).eq("material_id", materialId);
    }
  }

  const { error } = await supabase.from("materials").delete().eq("id", materialId);
  if (error) throw new Error(error.message);
  if (material.storage_path) await supabase.storage.from(BUCKET).remove([material.storage_path]);
  revalidatePath(`/enseignant/unites/${unitId}`);
}

export async function saveSlideTranscript(slideId: string, unitId: string, formData: FormData) {
  const transcript = String(formData.get("transcript") ?? "").trim().slice(0, 100_000);
  const { supabase } = await requireTeacher();
  const { error } = await supabase
    .from("slides")
    .update({ video_transcript: transcript || null })
    .eq("id", slideId);
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/unites/${unitId}`);
}

export type MaterialKind = Enums<"material_kind">;

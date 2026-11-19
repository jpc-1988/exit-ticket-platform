"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Enums, Json, TablesInsert } from "@/lib/supabase/database.types";
import { extractDocumentText, extractPdfSlides, type ExtractedSlide } from "@/lib/materials/extract";
import { requireTeacher } from "@/lib/teacher";

const BUCKET = "materials";

export type RegisterResult = { ok: true; summary: string; id?: string } | { ok: false; error: string };
type Client = Awaited<ReturnType<typeof requireTeacher>>["supabase"];

/** What a material row keeps in `metadata`. */
type MaterialMeta = {
  format?: "pdf" | "pptx" | "other";
  mime?: string;
  size?: number;
  page_count?: number;
  /** PDF decks are stored as page chunks. */
  chunks?: { path: string; from: number; to: number }[];
};

function storagePaths(m: { storage_path: string | null; metadata: Json }) {
  const meta = m.metadata as MaterialMeta | null;
  if (meta?.chunks?.length) return meta.chunks.map((c) => c.path);
  return m.storage_path ? [m.storage_path] : [];
}

async function ownedUnit(supabase: Client, unitId: string) {
  const { data } = await supabase.from("units").select("id").eq("id", unitId).maybeSingle();
  return Boolean(data);
}

// ---------------------------------------------------------------- PDF deck

const pdfDeckSchema = z.object({
  unitId: z.uuid(),
  fileName: z.string().min(1).max(200),
  size: z.number().int().nonnegative(),
  pageCount: z.number().int().min(1).max(1000),
  chunks: z
    .array(z.object({ path: z.string().min(1), from: z.number().int().min(1), to: z.number().int().min(1) }))
    .min(1)
    .max(500),
});

/**
 * The browser has split the PDF into page chunks and uploaded them to Storage.
 * Read each chunk's text and video links, then record the deck.
 */
export async function registerPdfDeck(input: z.infer<typeof pdfDeckSchema>): Promise<RegisterResult> {
  const parsed = pdfDeckSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Requête invalide." };
  const { unitId, fileName, size, pageCount, chunks } = parsed.data;

  const { supabase, user } = await requireTeacher();
  const paths = chunks.map((c) => c.path);
  const cleanup = () => supabase.storage.from(BUCKET).remove(paths);

  if (!paths.every((p) => p.startsWith(`${user.id}/${unitId}/`)) || !(await ownedUnit(supabase, unitId))) {
    return { ok: false, error: "Unité introuvable." };
  }

  try {
    const slides: ExtractedSlide[] = [];
    for (const chunk of [...chunks].sort((a, b) => a.from - b.from)) {
      const { data: blob, error } = await supabase.storage.from(BUCKET).download(chunk.path);
      if (error || !blob) throw new Error("Un morceau du fichier est introuvable après l'envoi.");
      slides.push(...(await extractPdfSlides(new Uint8Array(await blob.arrayBuffer()), chunk.from)));
    }
    if (slides.length !== pageCount) throw new Error("Nombre de pages incohérent après découpage.");

    const meta: MaterialMeta = { format: "pdf", mime: "application/pdf", size, page_count: pageCount, chunks };
    const { data: material, error } = await supabase
      .from("materials")
      .insert({
        unit_id: unitId,
        kind: "slides",
        title: fileName,
        storage_path: null,
        extracted_text: slides.map((s) => `[${s.number}] ${s.text}`).join("\n\n"),
        metadata: meta as Json,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    await mergeSlides(supabase, unitId, material.id, "pdf", slides);
    await removeOlderDecks(supabase, unitId, material.id, "pdf");

    revalidatePath(`/enseignant/unites/${unitId}`);
    return { ok: true, summary: deckSummary(slides) };
  } catch (e) {
    await cleanup();
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Lecture du fichier impossible." };
  }
}

// ---------------------------------------------------------------- PPTX deck

const pptxDeckSchema = z.object({
  unitId: z.uuid(),
  fileName: z.string().min(1).max(200),
  size: z.number().int().nonnegative(),
  slides: z
    .array(
      z.object({
        number: z.number().int().min(1),
        text: z.string().max(20_000),
        notes: z.string().max(20_000).optional(),
        videoUrls: z.array(z.url().max(2000)).max(20),
      }),
    )
    .min(1)
    .max(1000),
});

/**
 * The browser parsed the .pptx locally (it can weigh 100 MB+) and sends only
 * the text, speaker notes and video links. The file itself is not stored.
 */
export async function registerPptxDeck(input: z.infer<typeof pptxDeckSchema>): Promise<RegisterResult> {
  const parsed = pptxDeckSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Contenu du PowerPoint invalide." };
  const { unitId, fileName, size, slides } = parsed.data;

  const { supabase } = await requireTeacher();
  if (!(await ownedUnit(supabase, unitId))) return { ok: false, error: "Unité introuvable." };

  try {
    const meta: MaterialMeta = { format: "pptx", size, page_count: slides.length };
    const { data: material, error } = await supabase
      .from("materials")
      .insert({
        unit_id: unitId,
        kind: "slides",
        title: fileName,
        storage_path: null,
        extracted_text: slides
          .map((s) => `[${s.number}] ${s.text}${s.notes ? `\nNotes : ${s.notes}` : ""}`)
          .join("\n\n"),
        metadata: meta as Json,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    await mergeSlides(supabase, unitId, material.id, "pptx", slides);
    await removeOlderDecks(supabase, unitId, material.id, "pptx");

    revalidatePath(`/enseignant/unites/${unitId}`);
    return { ok: true, summary: deckSummary(slides) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Enregistrement impossible." };
  }
}

// ---------------------------------------------------------------- documents

const documentSchema = z.object({
  unitId: z.uuid(),
  path: z.string().min(1),
  fileName: z.string().min(1).max(200),
  mime: z.string().max(200),
  size: z.number().int().nonnegative(),
  kind: z.enum(["reading", "worksheet", "rubric", "transcript", "other"]),
});

export async function registerDocument(input: z.infer<typeof documentSchema>): Promise<RegisterResult> {
  const parsed = documentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Requête invalide." };
  const { unitId, path, fileName, mime, size, kind } = parsed.data;

  const { supabase, user } = await requireTeacher();
  if (!path.startsWith(`${user.id}/${unitId}/`) || !(await ownedUnit(supabase, unitId))) {
    return { ok: false, error: "Unité introuvable." };
  }

  try {
    const { data: blob, error: dlError } = await supabase.storage.from(BUCKET).download(path);
    if (dlError || !blob) throw new Error("Fichier introuvable après l'envoi.");
    const text = await extractDocumentText(new Uint8Array(await blob.arrayBuffer()), mime, fileName);
    const lower = fileName.toLowerCase();
    const meta: MaterialMeta = {
      format: lower.endsWith(".pdf") ? "pdf" : lower.endsWith(".pptx") ? "pptx" : "other",
      mime,
      size,
    };
    const { data: created, error } = await supabase
      .from("materials")
      .insert({
        unit_id: unitId,
        kind,
        title: fileName,
        storage_path: path,
        extracted_text: text,
        metadata: meta as Json,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    revalidatePath(`/enseignant/unites/${unitId}`);
    return { ok: true, id: created.id, summary: `Document ajouté (${text.length.toLocaleString("fr")} caractères lus).` };
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([path]);
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Lecture du fichier impossible." };
  }
}

// ---------------------------------------------------------------- slides

function deckSummary(slides: ExtractedSlide[]) {
  const videos = slides.reduce((n, s) => n + s.videoUrls.length, 0);
  const notes = slides.filter((s) => s.notes).length;
  return [
    `${slides.length} diapositives lues`,
    notes ? `${notes} avec notes` : null,
    videos ? `${videos} vidéo${videos > 1 ? "s" : ""} détectée${videos > 1 ? "s" : ""}` : null,
  ]
    .filter(Boolean)
    .join(", ")
    .concat(".");
}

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
    const prevFromPdf = (prev?.materials?.metadata as MaterialMeta | null)?.format === "pdf";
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
    // PPTX adds notes and video links; keeps the PDF's text and source when present.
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

  // A new deck shorter than the previous one drops the extra slides.
  const { error: trimError } = await supabase
    .from("slides")
    .delete()
    .eq("unit_id", unitId)
    .gt("number", incoming.length);
  if (trimError) throw new Error(trimError.message);
}

/** One deck per format per unit: a new PDF replaces the old PDF. */
async function removeOlderDecks(supabase: Client, unitId: string, keepId: string, format: string) {
  const { data: decks } = await supabase
    .from("materials")
    .select("id, storage_path, metadata")
    .eq("unit_id", unitId)
    .eq("kind", "slides")
    .neq("id", keepId);
  const old = (decks ?? []).filter((d) => (d.metadata as MaterialMeta | null)?.format === format);
  if (old.length === 0) return;
  // Slides now point at the new material, so this delete cascades nothing.
  await supabase.from("materials").delete().in("id", old.map((d) => d.id));
  const paths = old.flatMap(storagePaths);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

export async function deleteMaterial(materialId: string, unitId: string) {
  const { supabase } = await requireTeacher();
  const { data: material } = await supabase
    .from("materials")
    .select("id, kind, storage_path, metadata")
    .eq("id", materialId)
    .maybeSingle();
  if (!material) return;

  if (material.kind === "slides") {
    // Slides cascade-delete with their material. If the other format is
    // still there, re-point them to it so text and transcripts survive.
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
  const paths = storagePaths(material);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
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

// ---------------------------------------------------------------- AI reading check

export type DescribeResult =
  | { ok: false; error: string }
  | {
      ok: true;
      from: number;
      to: number;
      hasPdf: boolean;
      costUsd: number;
      result: import("@/lib/ai/understanding").Understanding;
    };

/** Describe one slide range (≤ 25 slides). The whole-unit check calls this batch by batch. */
export async function describeRange(unitId: string, from: number, to: number): Promise<DescribeResult> {
  const { MAX_UNDERSTANDING_SLIDES, describeSlides } = await import("@/lib/ai/understanding");
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
    return { ok: false, error: "Plage de diapositives invalide." };
  }
  if (to - from + 1 > MAX_UNDERSTANDING_SLIDES) {
    return { ok: false, error: `${MAX_UNDERSTANDING_SLIDES} diapositives maximum par vérification.` };
  }
  const { supabase } = await requireTeacher();
  try {
    const { buildLessonContext } = await import("@/lib/ai/lesson-context");
    const { estimateCostUsd } = await import("@/lib/ai/cost");
    const ctx = await buildLessonContext(supabase, { unitId, from, to });
    const { understanding, usage } = await describeSlides(ctx);
    return { ok: true, from, to, hasPdf: ctx.hasPdf, costUsd: estimateCostUsd([usage]), result: understanding };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Échec de la lecture." };
  }
}

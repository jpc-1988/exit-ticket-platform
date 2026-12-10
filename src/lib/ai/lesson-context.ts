import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { PDFDocument } from "pdf-lib";
import { meaningfulText } from "@/lib/materials/text";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;
type Chunk = { path: string; from: number; to: number };

export const MAX_SLIDES_PER_LESSON = 25;

export type LessonContext = {
  unitTitle: string;
  courseName: string;
  gradeLevel: number | null;
  from: number;
  to: number;
  /** Content blocks for the model: PDF pages (if any) then a text brief. */
  blocks: Anthropic.Messages.ContentBlockParam[];
  hasPdf: boolean;
  slideCount: number;
  /** Covered slides with no text and no page image (deck uploaded as PowerPoint): the AI cannot see them. */
  unseenSlides: number[];
};

/**
 * Everything the model needs about the slides covered in one lesson:
 * the PDF pages themselves (images included), the cleaned slide text,
 * speaker notes, video transcripts, the teacher's note, a short reminder of
 * earlier slides (for spaced review), and supporting documents.
 */
export async function buildLessonContext(
  supabase: Client,
  {
    unitId,
    from,
    to,
    teacherNote,
    documentIds = [],
  }: {
    unitId: string;
    from: number;
    to: number;
    teacherNote?: string | null;
    /** Supporting documents the teacher chose for this quiz. None by default. */
    documentIds?: string[];
  },
): Promise<LessonContext> {
  if (to - from + 1 > MAX_SLIDES_PER_LESSON) {
    throw new Error(`${MAX_SLIDES_PER_LESSON} diapositives maximum par quiz.`);
  }

  const { data: unit, error } = await supabase
    .from("units")
    .select(
      "title, course:courses(name, grade_level), materials(id, kind, title, extracted_text, metadata), slides(number, text, notes, video_urls, video_transcript)",
    )
    .eq("id", unitId)
    .single();
  if (error || !unit || !unit.course) throw new Error("Unité introuvable.");

  const slides = [...unit.slides].sort((a, b) => a.number - b.number);
  const covered = slides.filter((s) => s.number >= from && s.number <= to);
  if (covered.length === 0) throw new Error("Aucune diapositive dans cette plage.");
  const earlier = slides.filter((s) => s.number < from);

  // ---- PDF pages for the covered range
  const pdfDeck = unit.materials.find(
    (m) => m.kind === "slides" && (m.metadata as { format?: string } | null)?.format === "pdf",
  );
  const chunks = ((pdfDeck?.metadata as { chunks?: Chunk[] } | null)?.chunks ?? []).filter(
    (c) => c.to >= from && c.from <= to,
  );
  const blocks: Anthropic.Messages.ContentBlockParam[] = [];
  /** Slide number → page of the PDF sent, so the model cites the right slide for an image-only page. */
  const pageOf = new Map<number, number>();
  if (chunks.length) {
    const out = await PDFDocument.create();
    for (const chunk of chunks.sort((a, b) => a.from - b.from)) {
      const { data: blob, error: dlError } = await supabase.storage.from("materials").download(chunk.path);
      if (dlError || !blob) throw new Error("Impossible de lire le PDF du diaporama.");
      const doc = await PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
      const indexes: number[] = [];
      for (let n = Math.max(from, chunk.from); n <= Math.min(to, chunk.to); n++) {
        indexes.push(n - chunk.from);
        pageOf.set(n, out.getPageCount() + indexes.length);
      }
      (await out.copyPages(doc, indexes)).forEach((p) => out.addPage(p));
    }
    const bytes = await out.save({ useObjectStreams: true });
    blocks.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") },
      title: `Diapositives ${from} à ${to}`,
      context: `Page 1 de ce PDF = diapositive ${Math.min(...pageOf.keys())} du diaporama de l'unité ; le texte des diapositives indique la page de chacune.`,
    });
  }

  // ---- Video titles stored with the decks (oEmbed or the slide's alt text)
  const titles: Record<string, string> = Object.assign(
    {},
    ...unit.materials
      .filter((m) => m.kind === "slides")
      .map((m) => (m.metadata as { video_titles?: Record<string, string> } | null)?.video_titles ?? {}),
  );

  // ---- Text brief
  const lines: string[] = [];
  const unseenSlides: number[] = [];
  lines.push(`# Cours : ${unit.course.name}${unit.course.grade_level ? ` (grade ${unit.course.grade_level})` : ""}`);
  lines.push(`# Unité : ${unit.title}`);
  lines.push(`# Diapositives couvertes aujourd'hui : ${from} à ${to}`);
  if (teacherNote?.trim()) lines.push(`\n## Note de l'enseignant sur la séance d'aujourd'hui\n${teacherNote.trim()}`);

  lines.push(`\n## Contenu des diapositives couvertes`);
  for (const s of covered) {
    const page = pageOf.get(s.number);
    lines.push(`\n### Diapositive ${s.number}${page ? ` (page ${page} du PDF)` : ""}`);
    const text = meaningfulText(s.text);
    if (text) lines.push(text);
    else if (chunks.length) lines.push("(pas de texte : voir l'image)");
    else {
      // PowerPoint decks are parsed in the browser: no page image is sent. Without this line the
      // model would be told to look at an image it does not have.
      unseenSlides.push(s.number);
      lines.push("(pas de texte, et l'image de cette diapositive n'est pas transmise : ne pose AUCUNE question sur son contenu)");
    }
    if (s.notes) lines.push(`Notes de l'enseignant : ${s.notes}`);
    if (s.video_urls.length) {
      const named = s.video_urls.map((u) => titles[u]).filter(Boolean);
      if (named.length) lines.push(`Titre de la vidéo : ${named.map((n) => `« ${n} »`).join(", ")}`);
      lines.push(
        s.video_transcript
          ? `Transcription de la vidéo projetée :\n${s.video_transcript.slice(0, 15_000)}`
          : `(Vidéo projetée sans transcription : ne pose AUCUNE question sur son contenu.)`,
      );
    }
  }

  if (earlier.length) {
    lines.push(`\n## Rappel : diapositives des séances précédentes de l'unité (pour la révision espacée)`);
    for (const s of earlier) {
      const text = meaningfulText(s.text).replace(/\s*\n\s*/g, " ").slice(0, 300);
      if (text) lines.push(`- [${s.number}] ${text}`);
    }
  }

  const docs = unit.materials.filter((m) => m.kind !== "slides" && m.extracted_text && documentIds.includes(m.id));
  for (const d of docs) {
    const labels: Record<string, string> = {
      reading: "Lecture / source",
      worksheet: "Exemple d'exercice de l'enseignant",
      rubric: "Grille d'évaluation",
      transcript: "Transcription",
    };
    const label = labels[d.kind] ?? "Document";
    lines.push(`\n## ${label} : ${d.title}\n${d.extracted_text!.slice(0, 30_000)}`);
  }

  blocks.push({ type: "text", text: lines.join("\n") });

  return {
    unitTitle: unit.title,
    courseName: unit.course.name,
    gradeLevel: unit.course.grade_level,
    from,
    to,
    blocks,
    hasPdf: chunks.length > 0,
    slideCount: covered.length,
    unseenSlides,
  };
}

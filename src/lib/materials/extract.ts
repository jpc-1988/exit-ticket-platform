import "server-only";
import JSZip from "jszip";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

export type ExtractedSlide = {
  number: number;
  text: string;
  notes?: string;
  videoUrls: string[];
};

const VIDEO_URL = /(youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|loom\.com|drive\.google\.com\/file|\.mp4(\?|$)|\.mov(\?|$)|\.webm(\?|$))/i;

export function isVideoUrl(url: string) {
  return VIDEO_URL.test(url);
}

function clean(text: string) {
  return text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

// ---------------------------------------------------------------- PDF

/** One entry per page: text plus video links found in link annotations. */
export async function extractPdfSlides(data: Uint8Array): Promise<ExtractedSlide[]> {
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  const slides: ExtractedSlide[] = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const annotations: { subtype?: string; url?: string }[] = await page.getAnnotations();
    const videoUrls = [
      ...new Set(
        annotations
          .filter((a) => a.subtype === "Link" && typeof a.url === "string" && isVideoUrl(a.url))
          .map((a) => a.url as string),
      ),
    ];
    slides.push({ number: i + 1, text: clean(text[i] ?? ""), videoUrls });
  }
  return slides;
}

export async function extractPdfText(data: Uint8Array) {
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: true });
  return clean(text);
}

// ---------------------------------------------------------------- PPTX

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string) {
  return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    }
    return ENTITIES[e.toLowerCase()] ?? "";
  });
}

/** Text of a DrawingML part: one line per <a:p> paragraph. */
function drawingText(xml: string) {
  const paragraphs = xml.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) ?? [];
  return clean(
    paragraphs
      .map((p) => (p.match(/<a:t>([\s\S]*?)<\/a:t>/g) ?? []).map((t) => decodeXml(t.slice(5, -6))).join(""))
      .filter(Boolean)
      .join("\n"),
  );
}

type Rel = { id: string; type: string; target: string; external: boolean };

function parseRels(xml: string | undefined): Rel[] {
  if (!xml) return [];
  return (xml.match(/<Relationship\b[^>]*>/g) ?? []).map((tag) => {
    const attr = (name: string) => decodeXml(tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "");
    return {
      id: attr("Id"),
      type: attr("Type"),
      target: attr("Target"),
      external: attr("TargetMode") === "External",
    };
  });
}

function resolvePath(baseDir: string, target: string) {
  const parts = `${baseDir}/${target}`.split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p && p !== ".") out.push(p);
  }
  return out.join("/");
}

/** Slides in presentation order, with text, speaker notes and external video links. */
export async function extractPptxSlides(data: Uint8Array): Promise<ExtractedSlide[]> {
  const zip = await JSZip.loadAsync(data);
  const read = (path: string) => zip.file(path)?.async("string");

  const presentation = (await read("ppt/presentation.xml")) ?? "";
  const presRels = parseRels(await read("ppt/_rels/presentation.xml.rels"));
  const order = (presentation.match(/<p:sldId\b[^>]*>/g) ?? [])
    .map((tag) => tag.match(/r:id="([^"]+)"/)?.[1])
    .map((rid) => presRels.find((r) => r.id === rid)?.target)
    .filter((t): t is string => Boolean(t))
    .map((t) => resolvePath("ppt", t));

  const slides: ExtractedSlide[] = [];
  for (const [index, slidePath] of order.entries()) {
    const xml = (await read(slidePath)) ?? "";
    const fileName = slidePath.split("/").pop()!;
    const rels = parseRels(await read(`ppt/slides/_rels/${fileName}.rels`));

    const videoUrls = [
      ...new Set(
        rels
          .filter((r) => r.external && (/\/(video|media)$/.test(r.type) || isVideoUrl(r.target)))
          .map((r) => r.target),
      ),
    ];

    const notesRel = rels.find((r) => r.type.endsWith("/notesSlide"));
    let notes: string | undefined;
    if (notesRel) {
      const notesXml = (await read(resolvePath("ppt/slides", notesRel.target))) ?? "";
      // Skip the slide-image and slide-number placeholders; keep the body text.
      const bodies = notesXml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? [];
      notes = clean(
        bodies
          .filter((sp) => /<p:ph type="body"/.test(sp) || /<p:ph idx="1"/.test(sp))
          .map(drawingText)
          .join("\n"),
      );
    }

    slides.push({ number: index + 1, text: drawingText(xml), notes: notes || undefined, videoUrls });
  }
  return slides;
}

// ---------------------------------------------------------------- documents

export async function extractDocumentText(data: Uint8Array, mime: string, fileName: string) {
  const name = fileName.toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return extractPdfText(data);
  if (name.endsWith(".docx")) {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
    return clean(value);
  }
  if (name.endsWith(".pptx")) {
    const slides = await extractPptxSlides(data);
    return slides.map((s) => `[${s.number}] ${s.text}${s.notes ? `\nNotes : ${s.notes}` : ""}`).join("\n\n");
  }
  if (mime.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md")) {
    return clean(new TextDecoder().decode(data));
  }
  throw new Error("Format non pris en charge. Utilisez PDF, Word (.docx), PowerPoint (.pptx) ou texte.");
}

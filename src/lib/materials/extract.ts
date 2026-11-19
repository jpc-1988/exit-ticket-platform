import "server-only";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { cleanText, extractPptxSlides, isVideoUrl, type ExtractedSlide } from "./pptx";

export { extractPptxSlides, type ExtractedSlide };

/**
 * One entry per page: text plus video links found in link annotations.
 * `firstNumber` is the slide number of the first page (decks are split into
 * chunks before upload).
 */
export async function extractPdfSlides(data: Uint8Array, firstNumber = 1): Promise<ExtractedSlide[]> {
  // pdf.js detaches the buffer it is given: pass a copy so callers keep theirs.
  const pdf = await getDocumentProxy(data.slice());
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
    slides.push({ number: firstNumber + i, text: cleanText(text[i] ?? ""), videoUrls });
  }
  await pdf.cleanup();
  return slides;
}

export async function extractPdfText(data: Uint8Array) {
  const pdf = await getDocumentProxy(data.slice());
  const { text } = await extractText(pdf, { mergePages: true });
  await pdf.cleanup();
  return cleanText(text);
}

export async function extractDocumentText(data: Uint8Array, mime: string, fileName: string) {
  const name = fileName.toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return extractPdfText(data);
  if (name.endsWith(".docx")) {
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
    return cleanText(value);
  }
  if (name.endsWith(".pptx")) {
    const slides = await extractPptxSlides(data);
    return slides.map((s) => `[${s.number}] ${s.text}${s.notes ? `\nNotes : ${s.notes}` : ""}`).join("\n\n");
  }
  if (mime.startsWith("text/") || name.endsWith(".txt") || name.endsWith(".md")) {
    return cleanText(new TextDecoder().decode(data));
  }
  throw new Error("Format non pris en charge. Utilisez PDF, Word (.docx), PowerPoint (.pptx) ou texte.");
}

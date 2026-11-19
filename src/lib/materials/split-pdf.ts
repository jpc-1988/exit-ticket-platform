// Browser-side: split a large PDF into page chunks small enough for Storage
// (50 MB per file on the free plan) and for the Claude API (32 MB per request).
import { PDFDocument } from "pdf-lib";

export type PdfChunk = { from: number; to: number; bytes: Uint8Array };

const TARGET_PAGES = 10;
const MAX_CHUNK_BYTES = 30 * 1024 * 1024;

export async function splitPdf(
  file: Blob,
  onProgress?: (done: number, total: number) => void,
): Promise<{ pageCount: number; chunks: PdfChunk[] }> {
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const pageCount = source.getPageCount();
  const chunks: PdfChunk[] = [];

  async function build(from: number, to: number) {
    const doc = await PDFDocument.create();
    const pages = await doc.copyPages(
      source,
      Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i),
    );
    pages.forEach((p) => doc.addPage(p));
    return doc.save({ useObjectStreams: true });
  }

  async function add(from: number, to: number) {
    const bytes = await build(from, to);
    if (bytes.byteLength > MAX_CHUNK_BYTES && to > from) {
      const mid = Math.floor((from + to) / 2);
      await add(from, mid);
      await add(mid + 1, to);
      return;
    }
    if (bytes.byteLength > MAX_CHUNK_BYTES) {
      throw new Error(`La diapositive ${from} pèse à elle seule plus de 30 Mo. Compressez ses images.`);
    }
    chunks.push({ from, to, bytes });
    onProgress?.(to, pageCount);
  }

  for (let from = 1; from <= pageCount; from += TARGET_PAGES) {
    await add(from, Math.min(from + TARGET_PAGES - 1, pageCount));
  }
  return { pageCount, chunks };
}

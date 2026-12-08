import "server-only";

// Server side of the Google Slides import. The teacher's short-lived access
// token (scope drive.file, which covers only the deck they picked) is used for
// these calls and then dropped: it is never stored or logged.

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const SLIDES = "https://slides.googleapis.com/v1/presentations";
const PRESENTATION_MIME = "application/vnd.google-apps.presentation";
const MAX_PDF_BYTES = 300 * 1024 * 1024;

export type GoogleImportCode = "notFound" | "notSlides" | "tooBig" | "export" | "denied";

export class GoogleImportError extends Error {
  code: GoogleImportCode;
  constructor(code: GoogleImportCode) {
    super(code);
    this.code = code;
  }
}

export type GoogleSlideExtras = { notes?: string; videoUrls: string[]; videoTitles: Record<string, string> };

export type GoogleDeck = {
  name: string;
  pdf: Uint8Array;
  /** Per page of the PDF, in order; null when pages and slides could not be matched. */
  extras: GoogleSlideExtras[] | null;
};

async function google(url: string, token: string) {
  return fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
}

async function readCapped(res: Response): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_PDF_BYTES) throw new GoogleImportError("tooBig");
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_PDF_BYTES) throw new GoogleImportError("tooBig");
  return buf;
}

/** PDF export: the API endpoint (10 MB cap), then the file's export link for larger decks. */
async function exportPdf(fileId: string, token: string, exportLinks: Record<string, string> | undefined) {
  const res = await google(`${DRIVE}/${fileId}/export?mimeType=application%2Fpdf`, token);
  if (res.ok) return readCapped(res);
  if (res.status === 401) throw new GoogleImportError("denied");

  const link = exportLinks?.["application/pdf"];
  // Only ever send the token to Google's own export host.
  if (link && new URL(link).hostname === "docs.google.com") {
    const fallback = await google(link, token);
    if (fallback.ok && fallback.headers.get("content-type")?.includes("pdf")) return readCapped(fallback);
  }
  throw new GoogleImportError("export");
}

type TextElement = { textRun?: { content?: string } };
type PageElement = {
  objectId?: string;
  title?: string;
  description?: string;
  shape?: { text?: { textElements?: TextElement[] } };
  video?: { url?: string; source?: string; id?: string };
  elementGroup?: { children?: PageElement[] };
};
type Slide = {
  pageElements?: PageElement[];
  slideProperties?: {
    isSkipped?: boolean;
    notesPage?: {
      notesProperties?: { speakerNotesObjectId?: string };
      pageElements?: PageElement[];
    };
  };
};

function flatten(elements: PageElement[] = []): PageElement[] {
  return elements.flatMap((e) => [e, ...flatten(e.elementGroup?.children)]);
}

function shapeText(e: PageElement | undefined) {
  return (e?.shape?.text?.textElements ?? [])
    .map((t) => t.textRun?.content ?? "")
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function slideExtras(slide: Slide): GoogleSlideExtras & { skipped: boolean } {
  const notesPage = slide.slideProperties?.notesPage;
  const notesId = notesPage?.notesProperties?.speakerNotesObjectId;
  const notes = notesId ? shapeText(flatten(notesPage?.pageElements).find((e) => e.objectId === notesId)) : "";

  const videoUrls: string[] = [];
  const videoTitles: Record<string, string> = {};
  for (const e of flatten(slide.pageElements)) {
    const v = e.video;
    if (!v) continue;
    const url =
      v.url ??
      (v.source === "YOUTUBE" && v.id ? `https://www.youtube.com/watch?v=${v.id}` : null) ??
      (v.source === "DRIVE" && v.id ? `https://drive.google.com/file/d/${v.id}/view` : null);
    if (!url || videoUrls.includes(url)) continue;
    videoUrls.push(url);
    // Alt text title, when the teacher (or YouTube insertion) filled it in.
    const title = (e.title || e.description || "").trim();
    if (title) videoTitles[url] = title.slice(0, 300);
  }
  return { notes: notes || undefined, videoUrls, videoTitles, skipped: Boolean(slide.slideProperties?.isSkipped) };
}

const SLIDE_FIELDS =
  "slides(pageElements(objectId,title,description,video(url,source,id),elementGroup)," +
  "slideProperties(isSkipped,notesPage(notesProperties,pageElements(objectId,shape(text(textElements(textRun(content))))))))";

/** Speaker notes and videos per slide. Null if the Slides API refuses (the PDF is enough). */
async function readSlides(fileId: string, token: string) {
  const res = await google(`${SLIDES}/${fileId}?fields=${encodeURIComponent(SLIDE_FIELDS)}`, token);
  if (!res.ok) return null;
  const body = (await res.json()) as { slides?: Slide[] };
  return (body.slides ?? []).map(slideExtras);
}

/**
 * Fetch the picked deck: its PDF (what the AI looks at, images included) and,
 * per page, speaker notes and video links from the Slides API.
 * `countPages` reads the PDF's page count (done by the caller with pdf-lib).
 */
export async function fetchGoogleDeck(
  fileId: string,
  token: string,
  countPages: (pdf: Uint8Array) => Promise<number>,
): Promise<GoogleDeck> {
  const meta = await google(`${DRIVE}/${fileId}?fields=name,mimeType,exportLinks&supportsAllDrives=true`, token);
  if (meta.status === 401 || meta.status === 403) throw new GoogleImportError("denied");
  if (!meta.ok) throw new GoogleImportError("notFound");
  const file = (await meta.json()) as { name?: string; mimeType?: string; exportLinks?: Record<string, string> };
  if (file.mimeType !== PRESENTATION_MIME) throw new GoogleImportError("notSlides");

  const [pdf, slides] = await Promise.all([exportPdf(fileId, token, file.exportLinks), readSlides(fileId, token)]);
  const pages = await countPages(pdf);

  // Match PDF pages to slides. The export may or may not keep skipped slides:
  // accept either count, otherwise keep the PDF without notes rather than misplace them.
  let extras: GoogleSlideExtras[] | null = null;
  if (slides) {
    const shown = slides.filter((s) => !s.skipped);
    if (slides.length === pages) extras = slides;
    else if (shown.length === pages) extras = shown;
  }

  return { name: (file.name ?? "Google Slides").slice(0, 190), pdf, extras };
}

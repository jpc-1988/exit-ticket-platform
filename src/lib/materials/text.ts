// Isomorphic helpers for slide text.

const LABEL_TOKEN = /^([A-Z0-9]{1,2}|[•·▪●\-–—])$/;

/**
 * A line made only of uppercase letters / numbers of 1–2 characters
 * ("A", "1 2 3 … 23", "B C") is decoration: grid or map-frame labels,
 * page numbers, stray bullets. Lowercase words ("Et si ?") are kept.
 */
function isDecorativeLine(line: string) {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((t) => LABEL_TOKEN.test(t));
}

/** Slide text without decorative label lines. Used for previews and AI context. */
export function meaningfulText(text: string | null | undefined) {
  if (!text) return "";
  return text
    .split("\n")
    .filter((line) => line.trim() && !isDecorativeLine(line))
    .map((line) => line.replace(/^[•·▪●]\s*/, "").trim())
    .join("\n");
}

/** One-line preview: the meaningful text joined, cut at ~140 characters. */
export function previewLine(text: string | null | undefined) {
  const line = meaningfulText(text).replace(/\s*\n\s*/g, " ");
  return line.length > 140 ? `${line.slice(0, 139)}…` : line;
}

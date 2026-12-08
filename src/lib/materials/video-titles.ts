import "server-only";

// Titles of YouTube and Vimeo videos linked in a deck, through their public
// oEmbed endpoints (only the video link is sent). Used as context for the AI,
// which still asks nothing about a video's content without a transcript.

const OEMBED: { test: RegExp; endpoint: string }[] = [
  { test: /^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i, endpoint: "https://www.youtube.com/oembed?format=json&url=" },
  { test: /^https?:\/\/(www\.|player\.)?vimeo\.com\//i, endpoint: "https://vimeo.com/api/oembed.json?url=" },
];

async function oembedTitle(url: string): Promise<string | null> {
  const provider = OEMBED.find((p) => p.test.test(url));
  if (!provider) return null;
  try {
    const res = await fetch(provider.endpoint + encodeURIComponent(url), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { title?: unknown };
    return typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 300) : null;
  } catch {
    return null;
  }
}

/** Title per URL for the links that have none yet. Failures are skipped silently. */
export async function videoTitles(urls: string[], known: Record<string, string> = {}) {
  const missing = [...new Set(urls)].filter((u) => !known[u]).slice(0, 60);
  const found = await Promise.all(missing.map(async (u) => [u, await oembedTitle(u)] as const));
  const out: Record<string, string> = { ...known };
  for (const [u, title] of found) if (title) out[u] = title;
  return out;
}

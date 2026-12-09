/**
 * Reworded copies, found in code: a re-check question must be a new question,
 * not the quiz question with a few words changed. Pure, no model.
 */

/** Words that carry no content in fr / en / es questions. */
const STOP = new Set(
  (
    "les des une est que qui quoi quel quelle quels quelles dans pour par sur avec sans aux elle ils elles leur leurs son ses sont ont été être fait faire plus moins comme mais donc car pas cette ces cet " +
    "the and are was were for with what which who whom why how does did this that these those from into than then they their there have has had not but " +
    "los las del una uno por para con sin que qué cual cuál cuales son fue era como pero más menos este esta estos estas ese esa eso"
  ).split(" "),
);

/** Content words: lower case, accents and punctuation removed, 3 letters or more, no stop words. */
export function contentWords(text: string): Set<string> {
  const words = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return new Set(words);
}

/** Share of the shorter text's content words found in the other (0–1). */
export function overlap(a: string, b: string): number {
  const x = contentWords(a);
  const y = contentWords(b);
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  if (small.size === 0) return 0;
  let shared = 0;
  for (const w of small) if (big.has(w)) shared++;
  return shared / small.size;
}

/** At or above this share of content words, a re-check question counts as a reworded quiz question. */
export const COPY_OVERLAP = 0.7;
/** Shorter questions are too short to judge by words alone. */
export const MIN_WORDS = 4;

export type Copy = { round: number; question: number; quizIndex: number; overlap: number };

/**
 * Re-check questions (1-based round and question) that reword a quiz
 * question (0-based index in `quizPrompts`).
 */
export function recheckCopies(rounds: { recheck?: { prompt: string }[] }[], quizPrompts: string[]): Copy[] {
  const out: Copy[] = [];
  rounds.forEach((r, ri) =>
    (r.recheck ?? []).forEach((q, qi) => {
      if (contentWords(q.prompt).size < MIN_WORDS) return;
      let best = { quizIndex: -1, overlap: 0 };
      quizPrompts.forEach((p, pi) => {
        if (contentWords(p).size < MIN_WORDS) return;
        const o = overlap(q.prompt, p);
        if (o > best.overlap) best = { quizIndex: pi, overlap: o };
      });
      if (best.overlap >= COPY_OVERLAP) out.push({ round: ri + 1, question: qi + 1, ...best });
    }),
  );
  return out;
}

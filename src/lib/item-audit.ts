import type { Json } from "@/lib/supabase/database.types";

/*
 * Per-question audit from students' answers (deterministic code): success
 * rate, how each option was chosen, and what looks wrong. Used by the
 * quality page and at quiz close (a likely wrong key becomes a flag).
 */

/** Below these numbers of answers, a question is not judged. */
export const MIN_N = 8;
const MIN_N_UNUSED = 10;
/** Success rates at which a question is too easy / too hard to tell students apart. */
export const EASY = 0.95;
export const HARD = 0.2;

/**
 * One wrong answer drawing many students, more than the key. Wrong answers spread evenly
 * over a low key is guessing on a hard question, not a wrong key.
 */
export function doubtfulKey(counts: number[], correct: number | null, n: number) {
  if (n < MIN_N || correct === null) return false;
  const key = counts[correct] ?? 0;
  return counts.some((c, k) => k !== correct && c > key && c / n >= 0.4);
}
export type ItemFlag = "key" | "easy" | "hard" | "excluded" | "unverified";
export type ItemAudit = {
  session_id: string;
  item_id: string;
  position: number;
  prompt: string;
  type: "mcq" | "short";
  n: number;
  pCorrect: number | null;
  options: { text: string; count: number; correct: boolean }[];
  flags: ItemFlag[];
  /** Wrong options nobody chose (common with a small class: a hint, not a flag). */
  unusedOptions: number;
  note: string | null;
};
/** Per question, from the answers: right/wrong rates, how each option was chosen, and what looks wrong. */
export function auditItems(
  items: { id: string; session_id: string; position: number; prompt: string; type: string; options: Json | null; correct_option: number | null; excluded: boolean | null; exclusion_reason: string | null; checker_passed: boolean | null; checker_note: string | null }[],
  responses: { item_id: string; answer: Json; score: number | null }[],
  archived?: Record<string, { answered: number; score_sum: number }>,
): ItemAudit[] {
  return items.map((item) => {
    const mine = responses.filter((r) => r.item_id === item.id);
    const options = (Array.isArray(item.options) ? (item.options as string[]) : []).map((text, k) => ({
      text,
      count: mine.filter((r) => (r.answer as { choice?: number } | null)?.choice === k).length,
      correct: k === item.correct_option,
    }));
    const kept = archived?.[item.id];
    const n = kept ? kept.answered : mine.length;
    const sum = kept ? kept.score_sum : mine.reduce((x, r) => x + Number(r.score ?? 0), 0);
    const p = n ? sum / n : null;
    const flags: ItemFlag[] = [];
    if (item.type === "mcq" && !kept && doubtfulKey(options.map((o) => o.count), item.correct_option, n)) flags.push("key");
    if (p !== null && n >= MIN_N && p >= EASY) flags.push("easy");
    if (p !== null && n >= MIN_N && p <= HARD) flags.push("hard");
    if (item.excluded) flags.push("excluded");
    if (item.checker_passed === false) flags.push("unverified");
    return {
      session_id: item.session_id,
      item_id: item.id,
      position: item.position,
      prompt: item.prompt,
      type: item.type as "mcq" | "short",
      n,
      pCorrect: p,
      options: kept ? [] : options,
      flags,
      unusedOptions: item.type === "mcq" && !kept && n >= MIN_N_UNUSED ? options.filter((o) => !o.correct && o.count === 0).length : 0,
      note: item.excluded ? item.exclusion_reason : item.checker_passed === false ? item.checker_note : null,
    };
  });
}


type KeyNotes = {
  keySuspect: (q: number, option: string, pct: number) => string;
  keySuspectOrError: (q: number, option: string, pct: number, error: string) => string;
};

/**
 * The teacher's note on a doubtful key. A wrong option chosen more than the
 * key is either a wrong key or a wrong idea much of the class shares; when the
 * option carries an error of the quiz's catalogue, the note says so, so a
 * correct question does not read as an accusation.
 */
export function keySuspectNote(t: KeyNotes, position: number, option: string, pct: number, commonError: string | null): string {
  return commonError ? t.keySuspectOrError(position, option, pct, commonError) : t.keySuspect(position, option, pct);
}

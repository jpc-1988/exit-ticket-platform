/** Questions in a re-check written from now on. */
export const RECHECK_SIZE = 5;

/**
 * Right answers needed to pass a re-check of `size` questions: 4 of 5, the
 * quiz's 80 % "passed" bar. Sets written before the change hold 3 questions
 * and keep their original rule, 2 of 3.
 */
export function recheckPassMark(size: number): number {
  if (size <= 3) return Math.min(2, size);
  return Math.ceil(size * 0.8);
}

export type RecheckOutcome = "passed" | "next_round" | "failed";

/**
 * Score a re-check in code. Pass → done. Fail on round 1 → round 2 (when the
 * set has one). Fail on the last round → done, and the teacher is flagged.
 */
export function scoreRecheck(
  choices: number[],
  recheck: { correct_option: number }[],
  round: number,
  roundCount: number,
): { correct: number; passed: boolean; score_pct: number; outcome: RecheckOutcome } {
  const correct = recheck.reduce((n, q, i) => n + (choices[i] === q.correct_option ? 1 : 0), 0);
  const passed = correct >= recheckPassMark(recheck.length);
  const outcome: RecheckOutcome = passed ? "passed" : round === 1 && roundCount > 1 ? "next_round" : "failed";
  return { correct, passed, score_pct: Math.round((correct / recheck.length) * 10000) / 100, outcome };
}

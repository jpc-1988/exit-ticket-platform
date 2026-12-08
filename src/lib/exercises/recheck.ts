/** A student passes a re-check with at least 2 of 3 right. */
export const RECHECK_PASS = 2;

export type RecheckOutcome = "passed" | "next_round" | "failed";

/**
 * Score a 3-question re-check in code. Pass → done. Fail on round 1 →
 * round 2 (when the set has one). Fail on the last round → done, and the
 * teacher is flagged.
 */
export function scoreRecheck(
  choices: number[],
  recheck: { correct_option: number }[],
  round: number,
  roundCount: number,
): { correct: number; passed: boolean; score_pct: number; outcome: RecheckOutcome } {
  const correct = recheck.reduce((n, q, i) => n + (choices[i] === q.correct_option ? 1 : 0), 0);
  const passed = correct >= RECHECK_PASS;
  const outcome: RecheckOutcome = passed ? "passed" : round === 1 && roundCount > 1 ? "next_round" : "failed";
  return { correct, passed, score_pct: Math.round((correct / recheck.length) * 10000) / 100, outcome };
}

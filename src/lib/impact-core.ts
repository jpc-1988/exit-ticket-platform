/*
 * Pure rules for reading year-end statistics (sessions.archive_stats) on the
 * results and quality pages. Archives written before 2026-12-11 kept passes
 * only, so attempts are estimated from them; newer ones keep attempts.
 */

export type Rate = { n: number; of: number };

export type ArchivedPractice = {
  mandatory_assigned: number;
  mandatory_completed: number;
  recheck1_passed: number;
  recheck2_passed: number;
  failed_twice: number;
  recheck1_attempted?: number;
  recheck2_attempted?: number;
  mandatory_due?: number;
  mandatory_on_time?: number;
};

export type ArchivedSet = { students: number; r1_attempted: number; r1_passed: number };

export type PracticeTotals = { sent: number; r1: Rate; r2: Rate; failedTwice: number; passedAfterPractice: Rate };

/** Adds one archived quiz's practice figures to the running totals (mutates them). */
export function addArchivedPractice(
  p: ArchivedPractice,
  practice: PracticeTotals,
  mandatoryDone: Rate,
  onTime: Rate,
) {
  const hasAttempts = typeof p.recheck1_attempted === "number" && typeof p.recheck2_attempted === "number";
  // Old archives: tried round 1 ≈ passed it + went on to round 2 (misses students who stopped after failing round 1).
  const r1of = hasAttempts ? p.recheck1_attempted! : p.recheck1_passed + p.recheck2_passed + p.failed_twice;
  const r2of = hasAttempts ? p.recheck2_attempted! : p.recheck2_passed + p.failed_twice;
  // Live rule: failed twice = round 2 answered and not passed.
  const failedTwice = hasAttempts ? r2of - p.recheck2_passed : p.failed_twice;

  practice.sent += p.mandatory_assigned;
  practice.r1.n += p.recheck1_passed;
  practice.r1.of += r1of;
  practice.r2.n += p.recheck2_passed;
  practice.r2.of += r2of;
  practice.failedTwice += failedTwice;
  practice.passedAfterPractice.n += p.recheck1_passed + p.recheck2_passed;
  practice.passedAfterPractice.of += p.recheck1_passed + r2of;
  mandatoryDone.n += p.mandatory_completed;
  mandatoryDone.of += p.mandatory_assigned;
  if (typeof p.mandatory_due === "number" && typeof p.mandatory_on_time === "number") {
    onTime.n += p.mandatory_on_time;
    onTime.of += p.mandatory_due;
  }
}

/** Quality signal on a practice set's round-1 re-check, same thresholds live and archived. */
export function setSignal(r1: Rate): "too_easy" | "too_hard" | null {
  if (r1.of >= 4 && r1.n === r1.of) return "too_easy";
  if (r1.of >= 3 && r1.n === 0) return "too_hard";
  return null;
}

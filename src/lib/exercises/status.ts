import { teacherDict } from "@/lib/i18n/teacher";

/** How a student's practice for one quiz reads on the teacher's screens. */
export type PracticeStatus = { label: string; tone: "green" | "red" | "amber" | "grey" };

type Recheck = { round: number; passed: boolean | null; score_pct?: number | string | null; answers?: unknown };

/** Right answers out of questions of a re-check, from its stored score and answers (null when either is missing). */
export function recheckScore(r: Recheck): { correct: number; of: number } | null {
  const of = Array.isArray(r.answers) ? r.answers.length : 0;
  if (!of || r.score_pct === null || r.score_pct === undefined) return null;
  return { correct: Math.round((Number(r.score_pct) / 100) * of), of };
}

export function practiceStatus(
  a: { status: string; round: number; optional: boolean; due_at: string | null; release_at?: string; rechecks: Recheck[] },
  nowMs: number,
  /** The teacher marked the follow-up as seen with the student. */
  seen = false,
  lang = "fr",
): PracticeStatus {
  const t = teacherDict(lang).status;
  // « Relire avant envoi »: not released yet, the student does not see it.
  if (a.release_at && Date.parse(a.release_at) > nowMs) return { label: t.held, tone: "grey" };
  if (a.optional) return a.status === "completed" ? { label: t.optionalDone, tone: "green" } : { label: t.optional, tone: "grey" };
  if (a.rechecks.some((r) => r.round === 2 && r.passed === false)) {
    return seen ? { label: t.seen, tone: "grey" } : { label: t.toSee, tone: "red" };
  }
  if (a.status === "completed") {
    // Passed the re-check: say so, with the round and the score, not just "done".
    const passed = a.rechecks.filter((r) => r.passed).sort((x, y) => y.round - x.round)[0];
    if (passed) return { label: t.passedRecheck(passed.round, recheckScore(passed)), tone: "green" };
    return { label: t.done, tone: "green" };
  }
  const late = a.due_at !== null && Date.parse(a.due_at) < nowMs;
  const started = a.status === "in_progress";
  if (late) return { label: started ? t.lateStarted : t.late, tone: "red" };
  if (started) return { label: t.inProgress(a.round), tone: "amber" };
  return { label: t.todo, tone: "grey" };
}

/** Tag tone of each practice status (teacher screens; see Tag in components/ui). */
export const TONE_CLASS: Record<PracticeStatus["tone"], string> = {
  green: "text-green-800 before:bg-green-700",
  red: "text-red-800 before:bg-red-700",
  amber: "text-amber-800 before:bg-amber-600",
  grey: "text-neutral-600 before:bg-neutral-400",
};

type AssignmentLike = Parameters<typeof practiceStatus>[0] & { student_id: string };

/** Each student's practice for one quiz: the mandatory assignment first, else the optional one. */
export function practiceByStudent(
  assignments: AssignmentLike[],
  nowMs: number,
  /** Students whose failed re-checks the teacher marked as seen. */
  seen: Set<string | null>,
  lang = "fr",
): Record<string, PracticeStatus> {
  const out: Record<string, PracticeStatus> = {};
  for (const a of [...assignments].sort((x, y) => Number(x.optional) - Number(y.optional))) {
    if (!(a.student_id in out)) out[a.student_id] = practiceStatus(a, nowMs, seen.has(a.student_id), lang);
  }
  return out;
}

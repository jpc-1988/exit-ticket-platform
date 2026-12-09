import { teacherDict } from "@/lib/i18n/teacher";

/** How a student's practice for one quiz reads on the teacher's screens. */
export type PracticeStatus = { label: string; tone: "green" | "red" | "amber" | "grey" };

export function practiceStatus(
  a: { status: string; round: number; optional: boolean; due_at: string | null; release_at?: string; rechecks: { round: number; passed: boolean | null }[] },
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
  if (a.status === "completed") return { label: t.done, tone: "green" };
  const late = a.due_at !== null && Date.parse(a.due_at) < nowMs;
  const started = a.status === "in_progress";
  if (late) return { label: started ? t.lateStarted : t.late, tone: "red" };
  if (started) return { label: t.inProgress(a.round), tone: "amber" };
  return { label: t.todo, tone: "grey" };
}

export const TONE_CLASS: Record<PracticeStatus["tone"], string> = {
  green: "bg-green-50 text-green-800",
  red: "bg-red-50 text-red-800",
  amber: "bg-amber-50 text-amber-800",
  grey: "bg-neutral-100 text-neutral-700",
};

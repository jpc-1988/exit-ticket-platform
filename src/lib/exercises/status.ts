/** How a student's practice for one quiz reads on the teacher's screens. */
export type PracticeStatus = { label: string; tone: "green" | "red" | "amber" | "grey" };

export function practiceStatus(
  a: { status: string; round: number; optional: boolean; due_at: string | null; rechecks: { round: number; passed: boolean | null }[] },
  nowMs: number,
  /** The teacher marked the follow-up as seen with the student. */
  seen = false,
): PracticeStatus {
  if (a.optional) return a.status === "completed" ? { label: "facultatif · fait", tone: "green" } : { label: "facultatif", tone: "grey" };
  if (a.rechecks.some((r) => r.round === 2 && r.passed === false)) {
    return seen ? { label: "vu avec vous", tone: "grey" } : { label: "à revoir avec vous", tone: "red" };
  }
  if (a.status === "completed") return { label: "terminé", tone: "green" };
  const late = a.due_at !== null && Date.parse(a.due_at) < nowMs;
  const started = a.status === "in_progress";
  if (late) return { label: started ? "en retard · commencé" : "en retard", tone: "red" };
  if (started) return { label: `en cours${a.round === 2 ? " · tour 2" : ""}`, tone: "amber" };
  return { label: "à faire", tone: "grey" };
}

export const TONE_CLASS: Record<PracticeStatus["tone"], string> = {
  green: "bg-green-50 text-green-800",
  red: "bg-red-50 text-red-800",
  amber: "bg-amber-50 text-amber-800",
  grey: "bg-neutral-100 text-neutral-700",
};

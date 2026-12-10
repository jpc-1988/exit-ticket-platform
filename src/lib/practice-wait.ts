/**
 * What the student home says when the student has no practice to show.
 * Pure, so the three cases are tested; the page reads the rows.
 *
 * - "quiz_open": the student handed in a quiz the teacher has not closed yet. Practice is only
 *   written at close, so nobody can know yet whether there will be some.
 * - "preparing": a quiz the student handed in is closed but its practice is not fully written,
 *   or the student has a set held for the teacher's review (« Relire avant envoi »).
 * - "nothing": nothing is coming from the recent quizzes.
 * The same sentences for every student: they never say why a student has or has no practice.
 */
export type PracticeWait = "quiz_open" | "preparing" | "nothing";

/** Quizzes handed in further back than this no longer keep the student waiting. */
export const WAIT_WINDOW_DAYS = 7;

export type HandedIn = {
  submitted_at: string | null;
  session: { status: string; exercises_status: string | null; archive_stats: unknown } | null;
};

export function practiceWait(handedIn: HandedIn[], heldCount: number, now: number): PracticeWait {
  const since = now - WAIT_WINDOW_DAYS * 24 * 3600 * 1000;
  const recent = handedIn.filter((h) => h.session && h.submitted_at && Date.parse(h.submitted_at) > since);
  if (recent.some((h) => h.session!.status === "open")) return "quiz_open";
  if (heldCount > 0) return "preparing";
  // "failed" counts as not ready: the teacher resumes it from the quiz or class page.
  if (recent.some((h) => h.session!.status === "closed" && !h.session!.archive_stats && h.session!.exercises_status !== "done")) {
    return "preparing";
  }
  return "nothing";
}

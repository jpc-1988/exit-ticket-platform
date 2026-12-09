/**
 * Where a class stands in its slides: the last slide of the quiz launched most recently.
 * Recomputed when a quiz is deleted, so the next quiz form does not start after slides
 * whose quiz no longer exists. Pure.
 */
export type LaunchedQuiz = { unit_id: string; slide_to: number; opened_at: string | null };

export function classPosition(quizzes: LaunchedQuiz[]): { unitId: string | null; lastSlide: number } {
  const launched = quizzes.filter((q): q is LaunchedQuiz & { opened_at: string } => Boolean(q.opened_at));
  if (!launched.length) return { unitId: null, lastSlide: 0 };
  const latest = launched.reduce((a, b) => (b.opened_at > a.opened_at ? b : a));
  return { unitId: latest.unit_id, lastSlide: latest.slide_to };
}

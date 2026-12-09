/** Which refused question a quiz keeps anyway, flagged. Pure, tested. */

type SlotLike = { type: string; verdict?: { ok: boolean; independence?: boolean } };

/**
 * The checker's rule 6 (independence) fails the later of two items, and the
 * open question usually comes last, so it is the one dropped. When the plan
 * had open questions and none survived, keep the first one refused only for
 * independence: a free-text answer gives little away, and a quiz without its
 * open question loses what the class asked for. null = nothing to rescue.
 */
export function openQuestionToKeep<S extends SlotLike>(slots: S[], kept: S[]): S | null {
  if (!slots.some((s) => s.type === "short")) return null;
  if (kept.some((s) => s.type === "short")) return null;
  return slots.find((s) => s.type === "short" && !kept.includes(s) && s.verdict && !s.verdict.ok && s.verdict.independence) ?? null;
}

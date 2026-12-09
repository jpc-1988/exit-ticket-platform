/**
 * Teacher feedback on the AI's output: shared constants and the pure logic
 * the pages use (no database, no model). Feedback is recorded and shown on
 * the AI-quality page; it never reaches a prompt.
 */

export const FEEDBACK_KINDS = ["item", "exercise_set", "brief", "error_label"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const REASONS = [
  "wrong_fact",
  "ambiguous",
  "gives_away",
  "too_easy",
  "too_hard",
  "off_lesson",
  "language_level",
  "off_target",
  "not_useful",
  "other",
] as const;
export type Reason = (typeof REASONS)[number];

/** The reasons that make sense for each kind of output, in display order. */
export const REASONS_BY_KIND: Record<FeedbackKind, readonly Reason[]> = {
  item: ["wrong_fact", "ambiguous", "gives_away", "too_easy", "too_hard", "off_lesson", "language_level", "other"],
  exercise_set: ["wrong_fact", "ambiguous", "off_target", "too_easy", "too_hard", "off_lesson", "language_level", "other"],
  brief: ["wrong_fact", "not_useful", "off_lesson", "other"],
  error_label: ["wrong_fact", "ambiguous", "off_target", "other"],
};

export type EditKind = "manual" | "regenerated" | "request" | "deleted";

export const COMMENT_MAX = 500;

export type Verdict = "good" | "wrong";
export type FeedbackRow = {
  session_id: string;
  target_kind: string;
  target_id: string;
  verdict: string;
  reasons: string[];
  comment: string | null;
  edit?: unknown;
  snapshot: string;
  created_at: string;
};
export type CurrentFeedback = { verdict: Verdict; reasons: Reason[]; comment: string };

export function feedbackKey(kind: FeedbackKind, targetId: string) {
  return `${kind}:${targetId}`;
}

/** Brief points are identified by the brief's write time, so a rewritten brief starts fresh. */
export function briefTarget(writtenAt: string, point: number | "acquis") {
  return `${writtenAt}:${point}`;
}

/**
 * Clean a teacher's input: the verdict, reasons allowed for this kind (only
 * for "wrong", deduplicated, in display order) and a trimmed comment (only for "wrong").
 * Returns null when the input is not acceptable.
 */
export function normaliseFeedback(
  kind: string,
  verdict: string,
  reasons: unknown,
  comment: unknown,
): { kind: FeedbackKind; verdict: Verdict; reasons: Reason[]; comment: string | null } | null {
  if (!(FEEDBACK_KINDS as readonly string[]).includes(kind)) return null;
  if (verdict !== "good" && verdict !== "wrong") return null;
  const k = kind as FeedbackKind;
  const given = Array.isArray(reasons) ? reasons.filter((r): r is string => typeof r === "string") : [];
  const kept = verdict === "wrong" ? REASONS_BY_KIND[k].filter((r) => given.includes(r)) : [];
  // A comment goes with "wrong" only (the "good" click has no comment box).
  const text = verdict === "wrong" && typeof comment === "string" ? comment.trim().slice(0, COMMENT_MAX) : "";
  return { kind: k, verdict, reasons: kept, comment: text || null };
}

/** The current click verdicts of a quiz, by feedbackKey. Edits are not verdicts. */
export function currentFeedback(rows: FeedbackRow[]): Record<string, CurrentFeedback> {
  const out: Record<string, CurrentFeedback> = {};
  for (const r of rows) {
    if (r.verdict !== "good" && r.verdict !== "wrong") continue;
    if (!(FEEDBACK_KINDS as readonly string[]).includes(r.target_kind)) continue;
    out[feedbackKey(r.target_kind as FeedbackKind, r.target_id)] = {
      verdict: r.verdict,
      reasons: r.reasons.filter((x): x is Reason => (REASONS as readonly string[]).includes(x)),
      comment: r.comment ?? "",
    };
  }
  return out;
}

export type FeedbackSummary = {
  /** Click verdicts per kind. */
  byKind: Record<FeedbackKind, { good: number; wrong: number }>;
  /** Reasons given with "wrong", most frequent first. */
  reasons: { reason: Reason; n: number }[];
  /** Questions edited in the quiz editor before launch (distinct items), and edits by kind. */
  editedItems: number;
  edits: Record<EditKind, number>;
  /** "wrong" verdicts, newest first. */
  wrong: FeedbackRow[];
};

/**
 * What the teacher's own feedback says, for the AI-quality page. Counts only,
 * no rate: a teacher rarely clicks "good" on everything that is fine, so a
 * "share of wrong" would mislead.
 */
export function summariseFeedback(rows: FeedbackRow[]): FeedbackSummary {
  const byKind = Object.fromEntries(FEEDBACK_KINDS.map((k) => [k, { good: 0, wrong: 0 }])) as FeedbackSummary["byKind"];
  const reasonCounts = new Map<Reason, number>();
  const edits: Record<EditKind, number> = { manual: 0, regenerated: 0, request: 0, deleted: 0 };
  const editedItems = new Set<string>();
  const wrong: FeedbackRow[] = [];
  for (const r of rows) {
    if (!(FEEDBACK_KINDS as readonly string[]).includes(r.target_kind)) continue;
    const kind = r.target_kind as FeedbackKind;
    if (r.verdict === "edited") {
      const how = (r.edit as { kind?: string } | null)?.kind;
      if (how && how in edits) edits[how as EditKind]++;
      if (kind === "item") editedItems.add(`${r.session_id}:${r.target_id}`);
      continue;
    }
    if (r.verdict !== "good" && r.verdict !== "wrong") continue;
    byKind[kind][r.verdict]++;
    if (r.verdict === "wrong") {
      wrong.push(r);
      for (const reason of r.reasons) {
        if ((REASONS as readonly string[]).includes(reason)) reasonCounts.set(reason as Reason, (reasonCounts.get(reason as Reason) ?? 0) + 1);
      }
    }
  }
  return {
    byKind,
    reasons: [...reasonCounts.entries()].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n || REASONS.indexOf(a.reason) - REASONS.indexOf(b.reason)),
    editedItems: editedItems.size,
    edits,
    wrong: wrong.sort((a, b) => b.created_at.localeCompare(a.created_at)),
  };
}

/**
 * Whether the teacher may take this question out of the score: a scored
 * question of today's quiz (not spaced review), not already excluded, and at
 * least one other scored question must remain, or every student would get 0.
 */
export function canRemoveFromScore(
  items: { id: string; excluded: boolean; is_spaced_review: boolean }[],
  itemId: string,
): boolean {
  const scored = items.filter((i) => !i.excluded && !i.is_spaced_review);
  return scored.some((i) => i.id === itemId) && scored.length > 1;
}

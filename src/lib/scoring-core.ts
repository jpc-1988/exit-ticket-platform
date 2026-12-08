import { rankKeys, type ErrorIndex } from "@/lib/errors";
import type { Enums, Json } from "@/lib/supabase/database.types";

/*
 * Deterministic part of quiz scoring (no database, no model), used by
 * finalizeSession in scoring.ts and covered by tests.
 */

type Tier = Enums<"tier">;

export type Thresholds = { passed_threshold: number; fragile_threshold: number };

export type ScoredItem = {
  id: string;
  type: string;
  objective_key: string;
  correct_option: number | null;
  misconceptions: Json;
};

export type ScoredResponse = {
  item_id: string;
  student_id: string;
  answer: Json;
  score: number | null;
  error_key: string | null;
};

/** passed ≥ passed_threshold, fragile ≥ fragile_threshold, else not understood. */
export function tierFor(pct: number, t: Thresholds): Tier {
  return pct >= t.passed_threshold ? "passed" : pct >= t.fragile_threshold ? "fragile" : "not_understood";
}

/** Score lookup: a missing response (unanswered) counts as 0. */
export function scoreLookup(responses: Pick<ScoredResponse, "item_id" | "student_id" | "score">[]) {
  const scoreOf = new Map<string, number>();
  for (const r of responses) scoreOf.set(`${r.item_id}|${r.student_id}`, Number(r.score ?? 0));
  return (itemId: string, studentId: string) => scoreOf.get(`${itemId}|${studentId}`) ?? 0;
}

/**
 * Upper–lower discrimination index: share of the top 27 % (by score on the
 * other items) who got the item right, minus the share of the bottom 27 %.
 */
export function discrimination(
  itemId: string,
  itemIds: string[],
  students: string[],
  score: (item: string, student: string) => number,
) {
  const others = itemIds.filter((id) => id !== itemId);
  const ranked = students
    .map((s) => ({ s, rest: others.reduce((sum, id) => sum + score(id, s), 0) }))
    .sort((a, b) => b.rest - a.rest);
  const k = Math.max(1, Math.round(students.length * 0.27));
  const mean = (group: typeof ranked) => group.reduce((sum, g) => sum + score(itemId, g.s), 0) / group.length;
  return {
    d: mean(ranked.slice(0, k)) - mean(ranked.slice(-k)),
    p: students.reduce((sum, s) => sum + score(itemId, s), 0) / students.length,
  };
}

/** Minimum respondents before item analysis may exclude an item. */
export const ITEM_ANALYSIS_MIN_N = 15;

/**
 * Items that item analysis excludes: negative discrimination ("ambiguous"),
 * or near-zero discrimination on a very hard item ("hard"). At most a third
 * of the items, and never the last item of an objective. Nothing below
 * ITEM_ANALYSIS_MIN_N participants.
 */
export function itemsToExclude<I extends { id: string; objective_key: string }>(
  items: I[],
  participants: string[],
  score: (item: string, student: string) => number,
): { item: I; kind: "ambiguous" | "hard"; d: number; p: number }[] {
  if (participants.length < ITEM_ANALYSIS_MIN_N) return [];
  const ids = items.map((i) => i.id);
  const verdicts = items
    .map((item) => ({ item, ...discrimination(item.id, ids, participants, score) }))
    .filter((v) => v.d < 0 || (v.d < 0.1 && v.p < 0.3))
    .sort((a, b) => a.d - b.d);
  const max = Math.floor(items.length / 3);
  const out: { item: I; kind: "ambiguous" | "hard"; d: number; p: number }[] = [];
  for (const v of verdicts) {
    if (out.length >= max) break;
    const remaining = items.filter((i) => i.objective_key === v.item.objective_key && !out.some((e) => e.item.id === i.id));
    if (remaining.length <= 1) continue;
    out.push({ item: v.item, kind: v.d < 0 ? "ambiguous" : "hard", d: v.d, p: v.p });
  }
  return out;
}

/**
 * Each participant's level on the whole quiz, their errors ranked, and the
 * per-objective scores for the class report. Only participants (students who
 * submitted) get rows: absent students are never scored. Unanswered = 0.
 */
export function scoreQuiz(args: {
  participants: string[];
  /** Scored items: today's items, not excluded, not spaced review. */
  items: ScoredItem[];
  responses: ScoredResponse[];
  thresholds: Thresholds;
  errors: Pick<ErrorIndex, "keyOf">;
}) {
  const { participants, items, responses, thresholds, errors } = args;
  const score = scoreLookup(responses);

  const errorsOf = (studentId: string, its: ScoredItem[]) => {
    const counts = new Map<string, number>();
    for (const item of its) {
      const r = responses.find((x) => x.item_id === item.id && x.student_id === studentId);
      if (!r) continue;
      let key: string | null = null;
      if (item.type === "mcq") {
        const choice = (r.answer as { choice?: number } | null)?.choice;
        if (choice !== undefined && choice !== item.correct_option) key = errors.keyOf(item, choice);
      } else if (Number(r.score ?? 0) < 1) {
        key = r.error_key ?? null;
      }
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };

  const classCounts = new Map<string, number>();
  for (const sid of participants) {
    for (const [k, n] of errorsOf(sid, items)) classCounts.set(k, (classCounts.get(k) ?? 0) + n);
  }

  const results = participants.map((studentId) => {
    const correct = items.reduce((sum, i) => sum + score(i.id, studentId), 0);
    const pct = items.length ? (correct / items.length) * 100 : 0;
    return {
      student_id: studentId,
      score_pct: Math.round(pct * 100) / 100,
      correct,
      total: items.length,
      tier: tierFor(pct, thresholds),
      errors: rankKeys(errorsOf(studentId, items), classCounts),
    };
  });

  const objectiveKeys = [...new Set(items.map((i) => i.objective_key))];
  const objectives = participants.flatMap((studentId) =>
    objectiveKeys.map((key) => {
      const objItems = items.filter((i) => i.objective_key === key);
      const pct = (objItems.reduce((s, i) => s + score(i.id, studentId), 0) / objItems.length) * 100;
      return {
        student_id: studentId,
        objective_key: key,
        score_pct: Math.round(pct * 100) / 100,
        tier: tierFor(pct, thresholds),
        misconception_group: rankKeys(errorsOf(studentId, objItems), classCounts)[0] ?? null,
      };
    }),
  );

  return { results, objectives };
}

import type { Enums, Tables } from "@/lib/supabase/database.types";

type Tier = Enums<"tier">;

export type PlanEntry = {
  objective_key: string;
  tier: Exclude<Tier, "passed">;
  /** Stable key for the group: the misconception, or "plusieurs" for mixed small groups. */
  group_key: string;
  misconceptions: string[];
  studentIds: string[];
};

/** Minimum students sharing a misconception to get their own exercise set. */
const MIN_GROUP = 2;

export const MIXED = "plusieurs";

/**
 * Who needs which practice, deterministically, from per-objective scores
 * (the teacher's override wins over the computed tier). Students sharing a
 * misconception get a set aimed at it; the rest of the same tier and
 * objective share one set covering their various misconceptions.
 */
export function planExercises(scores: Tables<"objective_scores">[]): PlanEntry[] {
  const entries: PlanEntry[] = [];
  const byObjTier = new Map<string, Tables<"objective_scores">[]>();
  for (const s of scores) {
    const tier = s.tier_override ?? s.tier;
    if (tier === "passed") continue;
    const k = `${s.objective_key}|${tier}`;
    byObjTier.set(k, [...(byObjTier.get(k) ?? []), s]);
  }

  for (const [k, rows] of byObjTier) {
    const [objective_key, tier] = k.split("|") as [string, Exclude<Tier, "passed">];
    const byMisconception = new Map<string, string[]>();
    for (const r of rows) {
      const m = r.misconception_group ?? "général";
      byMisconception.set(m, [...(byMisconception.get(m) ?? []), r.student_id]);
    }
    const mixed: { students: string[]; misconceptions: string[] } = { students: [], misconceptions: [] };
    const named = [...byMisconception.entries()].filter(([m, ids]) => m !== "général" && ids.length >= MIN_GROUP);
    // One group is enough when nobody shares a misconception or the tier is tiny.
    if (named.length === 0 || rows.length <= MIN_GROUP) {
      entries.push({
        objective_key,
        tier,
        group_key: MIXED,
        misconceptions: [...byMisconception.keys()].filter((m) => m !== "général"),
        studentIds: rows.map((r) => r.student_id),
      });
      continue;
    }
    for (const [m, ids] of byMisconception) {
      if (named.some(([n]) => n === m)) {
        entries.push({ objective_key, tier, group_key: m, misconceptions: [m], studentIds: ids });
      } else {
        mixed.students.push(...ids);
        if (m !== "général") mixed.misconceptions.push(m);
      }
    }
    if (mixed.students.length) {
      entries.push({ objective_key, tier, group_key: MIXED, misconceptions: mixed.misconceptions, studentIds: mixed.students });
    }
  }
  return entries;
}

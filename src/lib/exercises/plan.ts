import type { Enums } from "@/lib/supabase/database.types";

type Tier = Enums<"tier">;
export type PracticeTier = Exclude<Tier, "passed">;

export type ResultRow = {
  student_id: string;
  tier: Tier;
  tier_override: Tier | null;
  /** This student's error keys, most frequent first. */
  errors: string[];
};

export type PlanEntry = {
  tier: PracticeTier;
  /** The error key the group shares, or "plusieurs" for the rest of the level. */
  group_key: string;
  /** Objective the targeted error concerns; "*" for a mixed group. */
  objective_key: string;
  /** Error keys the set targets (one for a shared error, the group's most common for a mixed one). */
  errorKeys: string[];
  /** Mandatory: both rounds and the re-checks. */
  studentIds: string[];
  /** Fragile students who made this group's error: round 1 as optional practice, no re-check. */
  optionalStudentIds: string[];
};

/** Minimum students sharing an error to get their own exercise set. */
const MIN_GROUP = 2;
/** Errors a mixed set may address. */
const MIXED_ERRORS = 3;

export const MIXED = "plusieurs";
export const ANY_OBJECTIVE = "*";

/**
 * Who does which practice, deterministically. The level comes from the
 * whole quiz (teacher override wins); the content targets errors:
 * 1. students whose main error is shared by ≥2 students of their level form a group;
 * 2. others join a group formed in step 1 if they also made that error;
 * 3. among the rest, any error shared by ≥2 forms a group (largest first);
 * 4. the remaining students of the level share one mixed set.
 * Only "not understood" students get generated (mandatory) practice. A
 * fragile student whose error matches a group gets that set's round 1 as
 * optional practice; otherwise nothing now, spaced review later.
 */
export function planExercises(results: ResultRow[], objectiveOf: (errorKey: string) => string | undefined): PlanEntry[] {
  const entries: PlanEntry[] = [];
  // Only "not understood" gets generated practice; fragile students borrow round 1 of a matching set.
  for (const tier of ["not_understood"] as const) {
    const rows = results
      .filter((r) => (r.tier_override ?? r.tier) === tier)
      .sort((a, b) => a.student_id.localeCompare(b.student_id));
    if (!rows.length) continue;

    const groups = new Map<string, string[]>();
    const assigned = new Set<string>();
    const join = (key: string, id: string) => {
      groups.set(key, [...(groups.get(key) ?? []), id]);
      assigned.add(id);
    };

    // 1. shared main error
    const primary = tally(rows.filter((r) => r.errors.length).map((r) => [r.errors[0]]));
    for (const r of rows) {
      const main = r.errors[0];
      if (main && (primary.get(main) ?? 0) >= MIN_GROUP) join(main, r.student_id);
    }
    // 2. secondary error matching an existing group
    for (const r of rows.filter((r) => !assigned.has(r.student_id))) {
      const key = r.errors.find((k) => groups.has(k));
      if (key) join(key, r.student_id);
    }
    // 3. any error shared among the rest
    for (;;) {
      const rest = rows.filter((r) => !assigned.has(r.student_id));
      const counts = tally(rest.map((r) => r.errors));
      const best = [...counts.entries()].filter(([, n]) => n >= MIN_GROUP).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      if (!best) break;
      for (const r of rest.filter((r) => r.errors.includes(best[0]))) join(best[0], r.student_id);
    }

    for (const [key, ids] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
      entries.push({ tier, group_key: key, objective_key: objectiveOf(key) ?? ANY_OBJECTIVE, errorKeys: [key], studentIds: ids, optionalStudentIds: [] });
    }

    // 4. the rest of the level
    const rest = rows.filter((r) => !assigned.has(r.student_id));
    if (rest.length) {
      const counts = tally(rest.map((r) => r.errors));
      const keys = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MIXED_ERRORS).map(([k]) => k);
      entries.push({ tier, group_key: MIXED, objective_key: ANY_OBJECTIVE, errorKeys: keys, studentIds: rest.map((r) => r.student_id), optionalStudentIds: [] });
    }
  }

  // Fragile: their first error that a mandatory group targets (no new generation).
  for (const r of results.filter((r) => (r.tier_override ?? r.tier) === "fragile").sort((a, b) => a.student_id.localeCompare(b.student_id))) {
    const entry = r.errors.map((k) => entries.find((e) => e.group_key === k)).find(Boolean);
    entry?.optionalStudentIds.push(r.student_id);
  }
  return entries;
}

/** In how many lists each key appears. */
function tally(lists: string[][]) {
  const counts = new Map<string, number>();
  for (const list of lists) for (const k of new Set(list)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

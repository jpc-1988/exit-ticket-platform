/**
 * Students × errors grid for one closed quiz (class page and quiz page).
 * Pure code from quiz_results: the code decides, from the answers.
 *
 * - A student with no quiz_results row is absent: shown, never counted.
 * - Tier = teacher override, else the computed tier.
 * - Columns = error keys made by at least one present student, most frequent
 *   first (ties by short label), capped at maxColumns; the rest are summed per
 *   row in « Autres ».
 * - Rows sorted by name, not by score: a score-sorted list reads like a ranking.
 */

export type Tier = "passed" | "fragile" | "not_understood";

export type GridInput = {
  /** The class roster at render time. */
  students: { id: string; name: string }[];
  /** quiz_results of one session. */
  results: { student_id: string; score_pct: number; tier: Tier; tier_override: Tier | null; errors: string[] }[];
  short: (key: string) => string;
  label: (key: string) => string;
  maxColumns?: number;
  /** Locale for sorting names and labels. */
  locale?: string;
};

export type GridRow = {
  id: string;
  name: string;
  absent: boolean;
  scorePct: number | null;
  tier: Tier | null;
  has: Set<string>;
  /** Errors of this student outside the shown columns. */
  others: number;
};

export type Grid = {
  columns: { key: string; short: string; label: string; count: number }[];
  /** Number of error keys beyond maxColumns. */
  otherCount: number;
  rows: GridRow[];
  present: number;
  enrolled: number;
};

export function buildErrorGrid({ students, results, short, label, maxColumns = 6, locale }: GridInput): Grid {
  const byStudent = new Map(results.map((r) => [r.student_id, r]));
  const roster = students.filter((s, i, all) => all.findIndex((x) => x.id === s.id) === i);

  const counts = new Map<string, number>();
  for (const s of roster) {
    const r = byStudent.get(s.id);
    if (!r) continue;
    for (const key of new Set(r.errors)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const ranked = [...counts.entries()]
    .filter(([, n]) => n > 0)
    .map(([key, count]) => ({ key, short: short(key), label: label(key), count }))
    .sort((a, b) => b.count - a.count || a.short.localeCompare(b.short, locale) || a.key.localeCompare(b.key));
  const columns = ranked.slice(0, Math.max(0, maxColumns));
  const shown = new Set(columns.map((c) => c.key));

  const rows: GridRow[] = roster
    .map((s) => {
      const r = byStudent.get(s.id);
      if (!r) return { id: s.id, name: s.name, absent: true, scorePct: null, tier: null, has: new Set<string>(), others: 0 };
      const errs = new Set(r.errors);
      return {
        id: s.id,
        name: s.name,
        absent: false,
        scorePct: r.score_pct,
        tier: r.tier_override ?? r.tier,
        has: new Set([...errs].filter((k) => shown.has(k))),
        others: [...errs].filter((k) => !shown.has(k)).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, locale) || a.id.localeCompare(b.id));

  return {
    columns,
    otherCount: ranked.length - columns.length,
    rows,
    present: rows.filter((r) => !r.absent).length,
    enrolled: rows.length,
  };
}

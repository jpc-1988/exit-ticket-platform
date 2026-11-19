import type { Json } from "@/lib/supabase/database.types";

/** A wrong idea from a quiz's catalogue (written with the quiz, teacher-facing). */
export type CatalogueError = { key: string; label: string; short?: string; objective_key: string };
export type ItemMisconception = { option: number; misconception: string; error_key?: string };

type ItemLike = { objective_key: string; misconceptions: Json };

/**
 * Error keys of a quiz. A distractor's key comes from the catalogue; quizzes
 * written before the catalogue existed (or distractors with an unknown key)
 * fall back to the distractor's own misconception text, so every wrong
 * choice still maps to a stable key.
 */
export function errorIndex(catalogueJson: Json | null | undefined, items: ItemLike[]) {
  const catalogue = ((catalogueJson as CatalogueError[] | null) ?? []).filter((e) => e?.key);
  const known = new Map(catalogue.map((e) => [e.key, e]));
  const legacyObjective = new Map<string, string>();
  for (const it of items) {
    for (const m of misconceptionsOf(it)) {
      const text = m.misconception?.trim();
      if (text && !legacyObjective.has(text)) legacyObjective.set(text, it.objective_key);
    }
  }
  const keyOf = (item: ItemLike, option: number): string | null => {
    const m = misconceptionsOf(item).find((x) => x.option === option);
    if (!m) return null;
    if (m.error_key && known.has(m.error_key)) return m.error_key;
    return m.misconception?.trim() || null;
  };
  return {
    catalogue,
    keyOf,
    label: (key: string) => known.get(key)?.label ?? key,
    /** A few words, for tables; long legacy texts are cut at a word boundary. */
    short: (key: string) => known.get(key)?.short?.trim() || clip(known.get(key)?.label ?? key, 60),
    objective: (key: string) => known.get(key)?.objective_key ?? legacyObjective.get(key),
    isKnown: (key: string) => known.has(key),
  };
}

export type ErrorIndex = ReturnType<typeof errorIndex>;

export function misconceptionsOf(item: { misconceptions: Json }): ItemMisconception[] {
  return (item.misconceptions as ItemMisconception[] | null) ?? [];
}

/** Keys most frequent first; ties by how common the key is in the class, then by key. */
export function rankKeys(counts: Map<string, number>, classCounts: Map<string, number>) {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (classCounts.get(b[0]) ?? 0) - (classCounts.get(a[0]) ?? 0) || a[0].localeCompare(b[0]))
    .map(([k]) => k);
}

function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : max).replace(/[\s,;:]+$/, "")}…`;
}

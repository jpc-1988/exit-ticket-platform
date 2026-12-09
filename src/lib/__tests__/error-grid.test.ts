import { describe, expect, it } from "vitest";
import { buildErrorGrid, type GridInput, type Tier } from "../error-grid";

const short = (k: string) => `s-${k}`;
const label = (k: string) => `label ${k}`;
const res = (student_id: string, errors: string[], tier: Tier = "fragile", score_pct = 60, tier_override: Tier | null = null) => ({
  student_id,
  errors,
  tier,
  score_pct,
  tier_override,
});
const base = (over: Partial<GridInput> = {}): GridInput => ({
  students: [
    { id: "a", name: "Alma B." },
    { id: "b", name: "Bilal C." },
    { id: "c", name: "Chloé D." },
  ],
  results: [],
  short,
  label,
  locale: "fr",
  ...over,
});

describe("buildErrorGrid", () => {
  it("shows a student without a result as absent and never counts them", () => {
    const g = buildErrorGrid(base({ results: [res("a", ["x"]), res("b", ["x"])] }));
    const c = g.rows.find((r) => r.id === "c")!;
    expect(c).toMatchObject({ absent: true, scorePct: null, tier: null, others: 0 });
    expect(c.has.size).toBe(0);
    expect(g.present).toBe(2);
    expect(g.enrolled).toBe(3);
    expect(g.columns).toEqual([{ key: "x", short: "s-x", label: "label x", count: 2 }]);
  });

  it("uses the teacher's override for the tier", () => {
    const g = buildErrorGrid(base({ results: [res("a", [], "fragile", 70, "passed"), res("b", [], "not_understood", 20)] }));
    expect(g.rows.find((r) => r.id === "a")!.tier).toBe("passed");
    expect(g.rows.find((r) => r.id === "b")!.tier).toBe("not_understood");
  });

  it("sorts columns by number of students, ties by short label, and caps them", () => {
    const g = buildErrorGrid(
      base({
        maxColumns: 2,
        results: [res("a", ["z", "y", "w"]), res("b", ["z", "y"]), res("c", ["z", "x"])],
      }),
    );
    expect(g.columns.map((c) => [c.key, c.count])).toEqual([
      ["z", 3],
      ["y", 2],
    ]);
    expect(g.otherCount).toBe(2);
    expect(g.rows.find((r) => r.id === "a")!.others).toBe(1);
    expect(g.rows.find((r) => r.id === "c")!.others).toBe(1);
    expect(g.rows.find((r) => r.id === "b")!.others).toBe(0);
  });

  it("breaks count ties by short label", () => {
    const g = buildErrorGrid(base({ results: [res("a", ["k2", "k1"])], short: (k) => (k === "k1" ? "b" : "a") }));
    expect(g.columns.map((c) => c.key)).toEqual(["k2", "k1"]);
  });

  it("has no « Autres » when every key fits", () => {
    const g = buildErrorGrid(base({ results: [res("a", ["x", "y"])] }));
    expect(g.otherCount).toBe(0);
    expect(g.rows.every((r) => r.others === 0)).toBe(true);
  });

  it("sorts rows by name, not by score", () => {
    const g = buildErrorGrid(
      base({
        students: [
          { id: "c", name: "Émile" },
          { id: "a", name: "Zoé" },
          { id: "b", name: "Alma" },
        ],
        results: [res("a", [], "passed", 100), res("b", [], "not_understood", 10), res("c", [], "fragile", 50)],
      }),
    );
    expect(g.rows.map((r) => r.name)).toEqual(["Alma", "Émile", "Zoé"]);
  });

  it("never makes a column from an error with no present student", () => {
    // A result for a student no longer on the roster is ignored.
    const g = buildErrorGrid(base({ results: [res("gone", ["ghost"]), res("a", ["x"])] }));
    expect(g.columns.map((c) => c.key)).toEqual(["x"]);
    expect(g.present).toBe(1);
  });

  it("counts a key once per student even if repeated", () => {
    const g = buildErrorGrid(base({ results: [res("a", ["x", "x", "x"])] }));
    expect(g.columns[0].count).toBe(1);
  });
});

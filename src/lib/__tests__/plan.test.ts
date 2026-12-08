import { describe, expect, it } from "vitest";
import { MIXED, ANY_OBJECTIVE, planExercises, type ResultRow } from "@/lib/exercises/plan";

const row = (student_id: string, tier: ResultRow["tier"], errors: string[], tier_override: ResultRow["tier"] | null = null): ResultRow => ({
  student_id,
  tier,
  tier_override,
  errors,
});
const objectiveOf = (k: string) => ({ e1: "A", e2: "A", e3: "B" })[k];

describe("planExercises", () => {
  it("gives nothing to passed students", () => {
    expect(planExercises([row("a", "passed", ["e1"]), row("b", "passed", ["e1"])], objectiveOf)).toEqual([]);
  });

  it("groups not-understood students who share a main error (≥2)", () => {
    const plan = planExercises([row("a", "not_understood", ["e1"]), row("b", "not_understood", ["e1", "e2"])], objectiveOf);
    expect(plan).toEqual([
      { tier: "not_understood", group_key: "e1", objective_key: "A", errorKeys: ["e1"], studentIds: ["a", "b"], optionalStudentIds: [] },
    ]);
  });

  it("puts a lone student into an existing group through a secondary error", () => {
    const plan = planExercises(
      [row("a", "not_understood", ["e1"]), row("b", "not_understood", ["e1"]), row("c", "not_understood", ["e3", "e1"])],
      objectiveOf,
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].studentIds).toEqual(["a", "b", "c"]);
  });

  it("forms groups from any error shared among the rest, then one mixed set", () => {
    const plan = planExercises(
      [
        row("a", "not_understood", ["e1", "e3"]),
        row("b", "not_understood", ["e2", "e3"]),
        row("c", "not_understood", ["e4"]),
        row("d", "not_understood", []),
      ],
      objectiveOf,
    );
    expect(plan.map((p) => [p.group_key, p.studentIds])).toEqual([
      ["e3", ["a", "b"]],
      [MIXED, ["c", "d"]],
    ]);
    expect(plan[1]).toMatchObject({ objective_key: ANY_OBJECTIVE, errorKeys: ["e4"] });
  });

  it("does not generate practice for fragile students; they borrow round 1 of a matching set", () => {
    const plan = planExercises(
      [
        row("a", "not_understood", ["e1"]),
        row("b", "not_understood", ["e1"]),
        row("f1", "fragile", ["e2", "e1"]),
        row("f2", "fragile", ["e3"]),
      ],
      objectiveOf,
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].studentIds).toEqual(["a", "b"]);
    expect(plan[0].optionalStudentIds).toEqual(["f1"]);
  });

  it("lets the teacher's override win over the computed tier", () => {
    const plan = planExercises(
      [row("a", "not_understood", ["e1"], "passed"), row("b", "fragile", ["e1"], "not_understood"), row("c", "not_understood", ["e1"])],
      objectiveOf,
    );
    expect(plan[0].studentIds).toEqual(["b", "c"]);
  });

  it("is deterministic whatever the input order", () => {
    const rows = [row("c", "not_understood", ["e2"]), row("a", "not_understood", ["e1"]), row("b", "not_understood", ["e1"]), row("d", "not_understood", ["e2"])];
    expect(planExercises(rows, objectiveOf)).toEqual(planExercises([...rows].reverse(), objectiveOf));
  });

  it("caps a mixed set at 3 error keys, most common first", () => {
    const plan = planExercises(
      [row("a", "not_understood", ["x1", "x2"]), row("b", "not_understood", ["x3"]), row("c", "not_understood", ["x4"])],
      () => undefined,
    );
    expect(plan).toHaveLength(1);
    expect(plan[0].group_key).toBe(MIXED);
    expect(plan[0].errorKeys).toHaveLength(3);
  });
});

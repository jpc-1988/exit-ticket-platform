import { describe, expect, it } from "vitest";
import { groupByStudent } from "../follow-up-rows";

describe("groupByStudent", () => {
  it("keeps one group per student, in order of first appearance", () => {
    const g = groupByStudent([
      { studentId: "paul", q: 4 },
      { studentId: "theo", q: 1 },
      { studentId: "paul", q: 3 },
      { studentId: "paul", q: 1 },
    ]);
    expect(g.map((x) => [x.studentId, x.rows.map((r) => r.q)])).toEqual([
      ["paul", [4, 3, 1]],
      ["theo", [1]],
    ]);
  });
  it("returns nothing for nothing", () => expect(groupByStudent([])).toEqual([]));
});

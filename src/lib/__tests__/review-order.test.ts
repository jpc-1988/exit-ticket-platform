import { describe, expect, it } from "vitest";
import { orderCandidates } from "../review";

const c = (id: string, count: number, retested: { right: number; total: number } | null, date = "2026-12-09") => ({ id, count, retested, session_date: date });

describe("orderCandidates", () => {
  it("puts errors not re-tested yet first, then by number of students", () => {
    const out = orderCandidates([c("fixed", 9, { right: 15, total: 18 }), c("a", 4, null), c("b", 6, null)]);
    expect(out.map((x) => x.id)).toEqual(["b", "a", "fixed"]);
  });
  it("breaks ties with the most recent quiz", () => {
    const out = orderCandidates([c("old", 3, null, "2026-12-01"), c("new", 3, null, "2026-12-08")]);
    expect(out.map((x) => x.id)).toEqual(["new", "old"]);
  });
});

import { describe, expect, it } from "vitest";
import { RECHECK_PASS, scoreRecheck } from "@/lib/exercises/recheck";

const keys = [{ correct_option: 1 }, { correct_option: 2 }, { correct_option: 0 }];

describe("scoreRecheck (pass = 2 of 3)", () => {
  it("passes with 3/3 and with 2/3", () => {
    expect(scoreRecheck([1, 2, 0], keys, 1, 2)).toMatchObject({ correct: 3, passed: true, outcome: "passed", score_pct: 100 });
    expect(scoreRecheck([1, 2, 3], keys, 1, 2)).toMatchObject({ correct: 2, passed: true, outcome: "passed", score_pct: 66.67 });
    expect(RECHECK_PASS).toBe(2);
  });

  it("sends a round-1 failure to round 2", () => {
    expect(scoreRecheck([1, 0, 1], keys, 1, 2)).toMatchObject({ correct: 1, passed: false, outcome: "next_round", score_pct: 33.33 });
  });

  it("fails for good after round 2 (the teacher is flagged)", () => {
    expect(scoreRecheck([0, 0, 1], keys, 2, 2)).toMatchObject({ correct: 0, passed: false, outcome: "failed" });
  });

  it("fails at round 1 when the set has a single round", () => {
    expect(scoreRecheck([0, 0, 1], keys, 1, 1).outcome).toBe("failed");
  });
});

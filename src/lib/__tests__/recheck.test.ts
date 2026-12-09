import { describe, expect, it } from "vitest";
import { RECHECK_SIZE, recheckPassMark, scoreRecheck } from "@/lib/exercises/recheck";

const keys5 = [{ correct_option: 1 }, { correct_option: 2 }, { correct_option: 0 }, { correct_option: 3 }, { correct_option: 1 }];
const keys3 = keys5.slice(0, 3);

describe("recheckPassMark", () => {
  it("is 4 of 5 for new re-checks (the quiz's 80 % bar)", () => {
    expect(RECHECK_SIZE).toBe(5);
    expect(recheckPassMark(5)).toBe(4);
  });
  it("keeps 2 of 3 for sets written before the change", () => {
    expect(recheckPassMark(3)).toBe(2);
  });
});

describe("scoreRecheck, 5 questions (pass = 4 of 5)", () => {
  it("passes with 5/5 and with 4/5", () => {
    expect(scoreRecheck([1, 2, 0, 3, 1], keys5, 1, 2)).toMatchObject({ correct: 5, passed: true, outcome: "passed", score_pct: 100 });
    expect(scoreRecheck([1, 2, 0, 3, 0], keys5, 1, 2)).toMatchObject({ correct: 4, passed: true, outcome: "passed", score_pct: 80 });
  });

  it("sends 3/5 on round 1 to round 2", () => {
    expect(scoreRecheck([1, 2, 0, 0, 0], keys5, 1, 2)).toMatchObject({ correct: 3, passed: false, outcome: "next_round", score_pct: 60 });
  });

  it("fails for good after round 2 (the teacher is flagged)", () => {
    expect(scoreRecheck([1, 2, 0, 0, 0], keys5, 2, 2)).toMatchObject({ correct: 3, passed: false, outcome: "failed" });
  });

  it("fails at round 1 when the set has a single round", () => {
    expect(scoreRecheck([0, 0, 1, 0, 0], keys5, 1, 1).outcome).toBe("failed");
  });
});

describe("scoreRecheck, legacy 3 questions (pass = 2 of 3)", () => {
  it("passes with 2/3", () => {
    expect(scoreRecheck([1, 2, 3], keys3, 1, 2)).toMatchObject({ correct: 2, passed: true, outcome: "passed", score_pct: 66.67 });
  });
  it("sends 1/3 to round 2", () => {
    expect(scoreRecheck([1, 0, 1], keys3, 1, 2)).toMatchObject({ correct: 1, passed: false, outcome: "next_round" });
  });
});

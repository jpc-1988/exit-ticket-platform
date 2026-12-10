import { describe, expect, it } from "vitest";
import { practiceByStudent, practiceStatus, recheckScore } from "@/lib/exercises/status";

const now = Date.parse("2026-12-10T15:00:00Z");
const base = { status: "assigned", round: 1, optional: false, due_at: null, rechecks: [] as { round: number; passed: boolean | null; score_pct?: number | null; answers?: unknown }[] };

describe("practiceStatus", () => {
  it("names a re-check passed in round 1 with its score", () => {
    const s = practiceStatus({ ...base, status: "completed", rechecks: [{ round: 1, passed: true, score_pct: 100, answers: [0, 1, 2, 3, 0] }] }, now);
    expect(s).toEqual({ label: "réussi, vérification 5/5", tone: "green" });
  });

  it("names a pass in round 2 after a failed round 1", () => {
    const s = practiceStatus(
      {
        ...base,
        status: "completed",
        round: 2,
        rechecks: [
          { round: 1, passed: false, score_pct: 40, answers: [0, 0, 0, 0, 0] },
          { round: 2, passed: true, score_pct: 80, answers: [0, 0, 0, 0, 0] },
        ],
      },
      now,
      false,
      "en",
    );
    expect(s).toEqual({ label: "passed in round 2, re-check 4/5", tone: "green" });
  });

  it("old 3-question re-checks and missing answers", () => {
    expect(recheckScore({ round: 1, passed: true, score_pct: 66.67, answers: [1, 1, 0] })).toEqual({ correct: 2, of: 3 });
    expect(practiceStatus({ ...base, status: "completed", rechecks: [{ round: 1, passed: true }] }, now).label).toBe("réussi");
  });

  it("two failed re-checks stay a teacher alert", () => {
    const s = practiceStatus({ ...base, status: "completed", round: 2, rechecks: [{ round: 1, passed: false }, { round: 2, passed: false }] }, now);
    expect(s.tone).toBe("red");
  });

  it("held practice is not the student's yet", () => {
    expect(practiceStatus({ ...base, release_at: "9999-12-31T00:00:00Z" }, now).tone).toBe("grey");
  });
});

describe("practiceByStudent", () => {
  it("prefers the mandatory assignment over an optional one", () => {
    const out = practiceByStudent(
      [
        { ...base, student_id: "a", optional: true, status: "completed" },
        { ...base, student_id: "a", status: "completed", rechecks: [{ round: 1, passed: true, score_pct: 80, answers: [0, 0, 0, 0, 0] }] },
        { ...base, student_id: "b", optional: true },
      ],
      now,
      new Set(),
    );
    expect(out.a.label).toBe("réussi, vérification 4/5");
    expect(out.b.label).toBe("facultatif");
  });
});

import { describe, expect, it } from "vitest";
import { addArchivedPractice, setSignal, type PracticeTotals } from "@/lib/impact-core";

const totals = () => ({
  practice: { sent: 0, r1: { n: 0, of: 0 }, r2: { n: 0, of: 0 }, failedTwice: 0, passedAfterPractice: { n: 0, of: 0 } } as PracticeTotals,
  done: { n: 0, of: 0 },
  onTime: { n: 0, of: 0 },
});

// 6 mandatory students: 3 pass round 1, 1 fails round 1 and stops, 2 do round 2 (1 passes, 1 fails).
const base = { mandatory_assigned: 6, mandatory_completed: 5, recheck1_passed: 3, recheck2_passed: 1, failed_twice: 1 };

describe("addArchivedPractice", () => {
  it("uses kept attempts when the archive has them", () => {
    const t = totals();
    addArchivedPractice({ ...base, recheck1_attempted: 6, recheck2_attempted: 2, mandatory_due: 6, mandatory_on_time: 4 }, t.practice, t.done, t.onTime);
    expect(t.practice.r1).toEqual({ n: 3, of: 6 });
    expect(t.practice.r2).toEqual({ n: 1, of: 2 });
    expect(t.practice.failedTwice).toBe(1);
    expect(t.practice.passedAfterPractice).toEqual({ n: 4, of: 5 });
    expect(t.done).toEqual({ n: 5, of: 6 });
    expect(t.onTime).toEqual({ n: 4, of: 6 });
  });

  it("estimates attempts for archives written before they were kept", () => {
    const t = totals();
    addArchivedPractice(base, t.practice, t.done, t.onTime);
    // The student who failed round 1 and stopped is missing from the estimate.
    expect(t.practice.r1).toEqual({ n: 3, of: 5 });
    expect(t.practice.r2).toEqual({ n: 1, of: 2 });
    expect(t.practice.passedAfterPractice).toEqual({ n: 4, of: 5 });
    expect(t.onTime).toEqual({ n: 0, of: 0 });
  });

  it("counts failed twice from round 2 answers, as the live page does", () => {
    const t = totals();
    // A flag can be missing (e.g. resolved or never written): the attempts still tell.
    addArchivedPractice({ ...base, failed_twice: 0, recheck1_attempted: 6, recheck2_attempted: 2 }, t.practice, t.done, t.onTime);
    expect(t.practice.failedTwice).toBe(1);
  });
});

describe("setSignal", () => {
  it("flags sets everyone or nobody passes, from enough students", () => {
    expect(setSignal({ n: 4, of: 4 })).toBe("too_easy");
    expect(setSignal({ n: 3, of: 3 })).toBeNull();
    expect(setSignal({ n: 0, of: 3 })).toBe("too_hard");
    expect(setSignal({ n: 0, of: 2 })).toBeNull();
    expect(setSignal({ n: 2, of: 5 })).toBeNull();
  });
});

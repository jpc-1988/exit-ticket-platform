import { describe, expect, it } from "vitest";
import { practiceWait, type HandedIn } from "../practice-wait";

const now = Date.parse("2026-12-10T15:00:00Z");
const hoursBefore = (h: number) => new Date(now - h * 3600 * 1000).toISOString();
const row = (status: string, exercises_status: string | null, h = 1, archive_stats: unknown = null): HandedIn => ({
  submitted_at: hoursBefore(h),
  session: { status, exercises_status, archive_stats },
});

describe("practiceWait", () => {
  it("says nothing is coming when no quiz was handed in", () => {
    expect(practiceWait([], 0, now)).toBe("nothing");
  });
  it("waits for the teacher to close a quiz the student handed in", () => {
    expect(practiceWait([row("open", null)], 0, now)).toBe("quiz_open");
  });
  it("waits while practice is being written, or failed and will be resumed", () => {
    expect(practiceWait([row("closed", "pending")], 0, now)).toBe("preparing");
    expect(practiceWait([row("closed", "generating")], 0, now)).toBe("preparing");
    expect(practiceWait([row("closed", "failed")], 0, now)).toBe("preparing");
  });
  it("waits while a set is held for the teacher's review", () => {
    expect(practiceWait([row("closed", "done")], 2, now)).toBe("preparing");
  });
  it("says nothing is coming once practice is written", () => {
    expect(practiceWait([row("closed", "done")], 0, now)).toBe("nothing");
  });
  it("ignores quizzes handed in more than a week ago and archived ones", () => {
    expect(practiceWait([row("open", null, 24 * 8)], 0, now)).toBe("nothing");
    expect(practiceWait([row("closed", "pending", 24 * 8)], 0, now)).toBe("nothing");
    expect(practiceWait([row("closed", "pending", 1, { n: 1 })], 0, now)).toBe("nothing");
  });
  it("ignores a quiz started but not handed in", () => {
    expect(practiceWait([{ submitted_at: null, session: { status: "open", exercises_status: null, archive_stats: null } }], 0, now)).toBe("nothing");
  });
});

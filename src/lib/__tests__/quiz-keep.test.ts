import { describe, expect, it } from "vitest";
import { openQuestionToKeep } from "../quiz-keep";

const mcq = { type: "mcq", verdict: { ok: true } };
const shortIndep = { type: "short", verdict: { ok: false, independence: true } };
const shortWrong = { type: "short", verdict: { ok: false } };

describe("openQuestionToKeep", () => {
  it("keeps the only open question refused for independence", () => {
    expect(openQuestionToKeep([mcq, shortIndep], [mcq])).toBe(shortIndep);
  });
  it("does not keep one refused for another reason", () => {
    expect(openQuestionToKeep([mcq, shortWrong], [mcq])).toBeNull();
  });
  it("does nothing when an open question is already kept", () => {
    const ok = { type: "short", verdict: { ok: true } };
    expect(openQuestionToKeep([mcq, ok, shortIndep], [mcq, ok])).toBeNull();
  });
  it("keeps at most one", () => {
    const other = { type: "short", verdict: { ok: false, independence: true } };
    expect(openQuestionToKeep([mcq, shortIndep, other], [mcq])).toBe(shortIndep);
  });
  it("does nothing for a quiz with no open question", () => {
    expect(openQuestionToKeep([mcq], [mcq])).toBeNull();
  });
});

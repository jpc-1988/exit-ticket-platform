import { describe, expect, it } from "vitest";
import { auditItems, keySuspectNote } from "@/lib/item-audit";
import { teacherDict } from "@/lib/i18n/teacher";

const item = {
  id: "q1",
  session_id: "s",
  position: 1,
  prompt: "?",
  type: "mcq",
  options: ["A", "B", "C", "D"],
  correct_option: 0,
  excluded: false,
  exclusion_reason: null,
  checker_passed: true,
  checker_note: null,
};
const answers = (choices: number[]) => choices.map((c) => ({ item_id: "q1", answer: { choice: c }, score: c === 0 ? 1 : 0 }));

describe("auditItems", () => {
  it("does not judge a question with fewer than 8 answers", () => {
    expect(auditItems([item], answers([1, 1, 1, 1, 1, 1, 1]))[0].flags).toEqual([]);
  });

  it("flags a doubtful key: one wrong option ≥40 % and chosen more than the key", () => {
    const a = auditItems([item], answers([1, 1, 1, 1, 0, 0, 0, 2]))[0];
    expect(a.flags).toContain("key");
  });

  it("does not flag the key when wrong answers are spread out (guessing)", () => {
    const a = auditItems([item], answers([0, 0, 1, 1, 2, 2, 3, 3]))[0];
    expect(a.flags).not.toContain("key");
  });

  it("flags too easy (≥95 %) and too hard (≤20 %)", () => {
    expect(auditItems([item], answers(Array(10).fill(0)))[0].flags).toEqual(["easy"]);
    expect(auditItems([item], answers([0, 1, 2, 3, 1, 2, 3, 1, 2, 3]))[0].flags).toContain("hard");
  });

  it("counts never-chosen wrong options from 10 answers, as a hint and not a flag", () => {
    const a = auditItems([item], answers([0, 0, 0, 0, 0, 0, 0, 1, 1, 0]))[0];
    expect(a.unusedOptions).toBe(2);
    expect(a.flags).toEqual([]);
  });
});

describe("keySuspectNote", () => {
  const t = teacherDict("fr").ai;
  it("names the widespread error when the option carries one", () => {
    const note = keySuspectNote(t, 2, "Aux paysans", 60, "Terre appartient aux paysans");
    expect(note).toContain("Terre appartient aux paysans");
    expect(note).toContain("60 %");
  });
  it("keeps the plain note otherwise", () => expect(keySuspectNote(t, 2, "Aux paysans", 60, null)).toBe(t.keySuspect(2, "Aux paysans", 60)));
});

import { describe, expect, it } from "vitest";
import { briefTarget, canRemoveFromScore, currentFeedback, feedbackKey, normaliseFeedback, summariseFeedback, type FeedbackRow } from "@/lib/feedback";

const row = (over: Partial<FeedbackRow>): FeedbackRow => ({
  session_id: "s1",
  target_kind: "item",
  target_id: "i1",
  verdict: "good",
  reasons: [],
  comment: null,
  snapshot: "Q",
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("normaliseFeedback", () => {
  it("rejects unknown kinds and verdicts", () => {
    expect(normaliseFeedback("slide", "good", [], "")).toBeNull();
    expect(normaliseFeedback("item", "edited", [], "")).toBeNull();
  });

  it("keeps only the reasons allowed for the kind, in display order, without duplicates", () => {
    const r = normaliseFeedback("brief", "wrong", ["other", "too_easy", "wrong_fact", "other", 3], "  vague  ");
    expect(r).toEqual({ kind: "brief", verdict: "wrong", reasons: ["wrong_fact", "other"], comment: "vague" });
  });

  it("drops reasons on a good verdict and empty comments", () => {
    expect(normaliseFeedback("item", "good", ["ambiguous"], "   ")).toEqual({ kind: "item", verdict: "good", reasons: [], comment: null });
  });

  it("drops the comment on a good verdict (a problem comment typed earlier must not stick to it)", () => {
    expect(normaliseFeedback("exercise_set", "good", ["off_target"], "parle du Nil")).toEqual({ kind: "exercise_set", verdict: "good", reasons: [], comment: null });
  });

  it("cuts comments at 500 characters", () => {
    expect(normaliseFeedback("item", "wrong", ["other"], "x".repeat(600))?.comment).toHaveLength(500);
  });
});

describe("currentFeedback", () => {
  it("maps click verdicts by kind and target, ignoring edits and unknown reasons", () => {
    const map = currentFeedback([
      row({ verdict: "wrong", reasons: ["ambiguous", "bogus"], comment: "two answers fit" }),
      row({ target_id: "i2", verdict: "edited" }),
      row({ target_kind: "brief", target_id: briefTarget("2026-12-01T10:00:00Z", 0) }),
    ]);
    expect(map[feedbackKey("item", "i1")]).toEqual({ verdict: "wrong", reasons: ["ambiguous"], comment: "two answers fit" });
    expect(map[feedbackKey("item", "i2")]).toBeUndefined();
    expect(map["brief:2026-12-01T10:00:00Z:0"]?.verdict).toBe("good");
  });
});

describe("summariseFeedback", () => {
  it("counts verdicts per kind, reasons, and distinct edited questions", () => {
    const s = summariseFeedback([
      row({ verdict: "good" }),
      row({ target_id: "i2", verdict: "wrong", reasons: ["ambiguous", "too_easy"], created_at: "2026-12-02T00:00:00Z" }),
      row({ target_id: "i3", verdict: "wrong", reasons: ["ambiguous"], created_at: "2026-12-03T00:00:00Z" }),
      row({ target_kind: "exercise_set", target_id: "x1", verdict: "wrong", reasons: ["off_target"], created_at: "2026-12-01T00:00:00Z" }),
      row({ target_id: "i4", verdict: "edited", edit: { kind: "manual" } }),
      row({ target_id: "i4", verdict: "edited", edit: { kind: "regenerated" } }),
      row({ target_id: "i5", verdict: "edited", edit: { kind: "deleted" } }),
    ]);
    expect(s.byKind.item).toEqual({ good: 1, wrong: 2 });
    expect(s.byKind.exercise_set).toEqual({ good: 0, wrong: 1 });
    expect(s.reasons).toEqual([
      { reason: "ambiguous", n: 2 },
      { reason: "too_easy", n: 1 },
      { reason: "off_target", n: 1 },
    ]);
    expect(s.editedItems).toBe(2);
    expect(s.edits).toEqual({ manual: 1, regenerated: 1, request: 0, deleted: 1 });
    expect(s.wrong.map((w) => w.target_id)).toEqual(["i3", "i2", "x1"]);
  });
});

describe("canRemoveFromScore", () => {
  const items = [
    { id: "a", excluded: false, is_spaced_review: false },
    { id: "b", excluded: false, is_spaced_review: false },
    { id: "c", excluded: true, is_spaced_review: false },
    { id: "r", excluded: false, is_spaced_review: true },
  ];

  it("allows a scored question while another one remains", () => {
    expect(canRemoveFromScore(items, "a")).toBe(true);
  });

  it("refuses spaced review, already excluded and unknown questions", () => {
    expect(canRemoveFromScore(items, "r")).toBe(false);
    expect(canRemoveFromScore(items, "c")).toBe(false);
    expect(canRemoveFromScore(items, "zz")).toBe(false);
  });

  it("refuses the last scored question", () => {
    expect(canRemoveFromScore([items[0], items[2], items[3]], "a")).toBe(false);
  });
});

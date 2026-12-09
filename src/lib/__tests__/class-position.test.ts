import { describe, expect, it } from "vitest";
import { classPosition } from "../class-position";

describe("classPosition", () => {
  it("starts over when no quiz was launched", () => {
    expect(classPosition([])).toEqual({ unitId: null, lastSlide: 0 });
    expect(classPosition([{ unit_id: "u1", slide_to: 9, opened_at: null }])).toEqual({ unitId: null, lastSlide: 0 });
  });
  it("follows the quiz launched most recently, whatever the order", () => {
    const quizzes = [
      { unit_id: "u1", slide_to: 15, opened_at: "2026-12-08T10:00:00Z" },
      { unit_id: "u2", slide_to: 6, opened_at: "2026-12-09T10:00:00Z" },
      { unit_id: "u1", slide_to: 9, opened_at: "2026-12-01T10:00:00Z" },
      { unit_id: "u2", slide_to: 12, opened_at: null },
    ];
    expect(classPosition(quizzes)).toEqual({ unitId: "u2", lastSlide: 6 });
  });
});

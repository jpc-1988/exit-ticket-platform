import { describe, expect, it } from "vitest";
import { gradingCheck, isGrade, teacherGrade } from "@/lib/grading-check";

describe("gradingCheck", () => {
  it("counts checked answers and the direction of disagreements", () => {
    const c = gradingCheck([
      { score: 1, graded_by: "model", model_score: null }, // not checked
      { score: 1, graded_by: "teacher", model_score: 1 }, // confirmed
      { score: 0, graded_by: "teacher", model_score: 0.5 }, // model too generous
      { score: "0.5", graded_by: "teacher", model_score: "1" }, // numeric strings from Postgres
      { score: 1, graded_by: "teacher", model_score: 0 }, // model too severe
      { score: 1, graded_by: "code", model_score: null }, // MCQ: ignored
      { score: null, graded_by: null, model_score: null }, // not graded yet: ignored
    ]);
    expect(c).toEqual({ modelGraded: 5, checked: 4, same: 1, modelHigher: 2, modelLower: 1 });
  });

  it("ignores a teacher row without a model score", () => {
    expect(gradingCheck([{ score: 1, graded_by: "teacher", model_score: null }]).checked).toBe(0);
  });
});

describe("teacherGrade", () => {
  it("keeps the model's score the first time", () => {
    expect(teacherGrade({ score: 1, graded_by: "model", model_score: null, error_key: null }, 0)).toEqual({
      score: 0,
      graded_by: "teacher",
      model_score: 1,
      error_key: null,
    });
  });

  it("keeps the original model score on a second change", () => {
    expect(teacherGrade({ score: 0, graded_by: "teacher", model_score: 1, error_key: null }, 0.5).model_score).toBe(1);
  });

  it("clears the error key on full credit and keeps it otherwise", () => {
    const cur = { score: 0, graded_by: "model", model_score: null, error_key: "e1" };
    expect(teacherGrade(cur, 1).error_key).toBeNull();
    expect(teacherGrade(cur, 0.5).error_key).toBe("e1");
  });
});

describe("isGrade", () => {
  it("accepts 0, 0.5 and 1 only", () => {
    expect([0, 0.5, 1].every(isGrade)).toBe(true);
    expect(isGrade(0.7)).toBe(false);
    expect(isGrade("1")).toBe(false);
  });
});

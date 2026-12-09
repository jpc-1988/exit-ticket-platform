/**
 * Teacher check of the model's short-answer grades. Pure: no database, no model.
 *
 * A short answer graded by the model has graded_by = "model". Once the teacher
 * confirms or changes it, graded_by = "teacher" and model_score keeps what the
 * model gave. Agreement is counted on checked answers only.
 */

export type GradedRow = { score: number | string | null; graded_by: string | null; model_score: number | string | null };

export type GradingCheck = {
  /** Short answers the model graded (checked or not). */
  modelGraded: number;
  /** Of those, answers the teacher checked. */
  checked: number;
  /** Teacher kept the model's score. */
  same: number;
  /** Model gave more credit than the teacher. */
  modelHigher: number;
  /** Model gave less credit than the teacher. */
  modelLower: number;
};

export const GRADES = [0, 0.5, 1] as const;
export type Grade = (typeof GRADES)[number];

export function isGrade(x: unknown): x is Grade {
  return typeof x === "number" && (GRADES as readonly number[]).includes(x);
}

/** Only rows of short answers should be passed in (MCQ rows are graded by code). */
export function gradingCheck(rows: GradedRow[]): GradingCheck {
  const out: GradingCheck = { modelGraded: 0, checked: 0, same: 0, modelHigher: 0, modelLower: 0 };
  for (const r of rows) {
    if (r.graded_by === "model") {
      out.modelGraded++;
      continue;
    }
    if (r.graded_by !== "teacher" || r.model_score === null) continue;
    out.modelGraded++;
    out.checked++;
    const teacher = Number(r.score ?? 0);
    const model = Number(r.model_score);
    if (model === teacher) out.same++;
    else if (model > teacher) out.modelHigher++;
    else out.modelLower++;
  }
  return out;
}

/**
 * The values to write when the teacher sets a grade. The model's score is kept
 * the first time (later changes keep the original). Full credit clears the
 * error key; a lower grade keeps the one the model chose, if any.
 */
export function teacherGrade(
  current: { score: number | string | null; graded_by: string | null; model_score: number | string | null; error_key: string | null },
  grade: Grade,
): { score: number; graded_by: "teacher"; model_score: number | null; error_key: string | null } {
  const modelScore =
    current.graded_by === "model" ? Number(current.score ?? 0) : current.model_score === null ? null : Number(current.model_score);
  return { score: grade, graded_by: "teacher", model_score: modelScore, error_key: grade === 1 ? null : current.error_key };
}

/**
 * Short answers go to the grader numbered 1…n (never student ids: shorter, and
 * nothing that identifies a student). Splits what came back into the grades
 * per position and the numbers still missing; a grade for an unknown number,
 * or a second grade for the same number, is ignored.
 */
export function matchGrades<G>(count: number, grades: { id: string; grade: G }[]): { byIndex: Map<number, G>; missing: number[] } {
  const byIndex = new Map<number, G>();
  for (const g of grades) {
    const n = Number(g.id.trim());
    if (!Number.isInteger(n) || n < 1 || n > count || byIndex.has(n - 1)) continue;
    byIndex.set(n - 1, g.grade);
  }
  const missing: number[] = [];
  for (let i = 0; i < count; i++) if (!byIndex.has(i)) missing.push(i);
  return { byIndex, missing };
}

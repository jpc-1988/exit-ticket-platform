/**
 * The exercise reviewer's verdict, and whether what is left after the
 * corrections is worth the teacher's attention. Pure, tested.
 */
export type Verdict = {
  ok: boolean;
  problem?: string;
  /** The reviewer's call: a wrong or arguable key, a factual error, feedback contradicting its option, a wrong order. */
  serious?: boolean;
  modelOk?: boolean;
  /** Re-check questions the word-overlap check found copied from the quiz. */
  copies?: number;
};

/**
 * Only problems that can teach something wrong reach « À suivre ». Form
 * (a longer right answer), closeness to a quiz question, difficulty or
 * wording stay in the generation log and on the Quality page: in the 8A
 * stress test they flagged 7 of 8 sets, and a list that is always full is
 * a list nobody reads. An unknown severity counts as serious.
 */
export function flagsTeacher(v: Verdict): boolean {
  if (v.ok) return false;
  if (v.modelOk) return false; // only the word-overlap check failed it
  return v.serious !== false;
}

/**
 * The model's verdict plus what the code found: copies of quiz questions, and
 * other form problems (a cited slide outside the lesson), never serious. The model's severity is kept:
 * dropping it made every set with a copy look serious ("unknown counts as serious"),
 * so a set whose only leftovers were closeness to the quiz reached the teacher's list.
 */
export function withCopies(model: Verdict, copyNotes: string[], otherNotes: string[] = []): Verdict {
  if (!copyNotes.length && !otherNotes.length) return { ...model, copies: 0 };
  return {
    ok: false,
    problem: [model.ok ? null : model.problem, ...copyNotes, ...otherNotes].filter(Boolean).join("\n"),
    serious: model.ok ? false : model.serious,
    modelOk: model.ok,
    copies: copyNotes.length,
  };
}

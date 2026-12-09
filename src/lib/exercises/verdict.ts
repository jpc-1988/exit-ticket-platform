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

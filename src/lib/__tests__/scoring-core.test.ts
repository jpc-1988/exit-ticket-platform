import { describe, expect, it } from "vitest";
import { errorIndex } from "@/lib/errors";
import { ITEM_ANALYSIS_MIN_N, discrimination, itemsToExclude, scoreLookup, scoreQuiz, tierFor, type ScoredItem, type ScoredResponse } from "@/lib/scoring-core";

const T = { passed_threshold: 80, fragile_threshold: 50 };

describe("tierFor (default cut-offs 80 / 50)", () => {
  it.each([
    [100, "passed"],
    [80, "passed"],
    [79.99, "fragile"],
    [50, "fragile"],
    [49.99, "not_understood"],
    [0, "not_understood"],
  ])("%s %% → %s", (pct, tier) => expect(tierFor(pct, T)).toBe(tier));

  it("follows the class's own thresholds", () => {
    expect(tierFor(70, { passed_threshold: 70, fragile_threshold: 40 })).toBe("passed");
    expect(tierFor(39, { passed_threshold: 70, fragile_threshold: 40 })).toBe("not_understood");
  });
});

// A 5-question quiz: 4 MCQ (key = option 0) on two objectives, 1 short answer.
const mcq = (id: string, objective: string, keys: (string | undefined)[]): ScoredItem => ({
  id,
  type: "mcq",
  objective_key: objective,
  correct_option: 0,
  misconceptions: keys.map((k, i) => ({ option: i + 1, misconception: `idea ${k}`, error_key: k })),
});
const items: ScoredItem[] = [
  mcq("q1", "A", ["e1", "e2", "e3"]),
  mcq("q2", "A", ["e1", "e2", "e3"]),
  mcq("q3", "B", ["e2", "e3", "e1"]),
  mcq("q4", "B", ["e3", "e1", "e2"]),
  { id: "q5", type: "short", objective_key: "B", correct_option: null, misconceptions: [] },
];
const catalogue = ["e1", "e2", "e3"].map((key) => ({ key, label: key, objective_key: "A" }));
const errors = errorIndex(catalogue, items);

const choice = (item: string, student: string, c: number): ScoredResponse => ({
  item_id: item,
  student_id: student,
  answer: { choice: c },
  score: c === 0 ? 1 : 0,
  error_key: null,
});
const short = (student: string, score: number, error_key: string | null = null): ScoredResponse => ({
  item_id: "q5",
  student_id: student,
  answer: { text: "…" },
  score,
  error_key,
});

describe("scoreQuiz", () => {
  const responses: ScoredResponse[] = [
    // s1: all right → 100 %
    ...["q1", "q2", "q3", "q4"].map((q) => choice(q, "s1", 0)),
    short("s1", 1),
    // s2: 3 of 5 (one MCQ wrong with e1, short answer half credit with e2) → 3.5/5 = 70 % fragile
    choice("q1", "s2", 1), choice("q2", "s2", 0), choice("q3", "s2", 0), choice("q4", "s2", 0),
    short("s2", 0.5, "e2"),
    // s3: answered only q1 (right); unanswered = wrong → 1/5 = 20 %
    choice("q1", "s3", 0),
    // s4: absent (no submission) but has a stray response row: must not be scored
    choice("q1", "s4", 0),
  ];
  const { results, objectives } = scoreQuiz({ participants: ["s1", "s2", "s3"], items, responses, thresholds: T, errors });
  const by = (id: string) => results.find((r) => r.student_id === id)!;

  it("scores the whole quiz, half credit included", () => {
    expect(by("s1")).toMatchObject({ correct: 5, total: 5, score_pct: 100, tier: "passed" });
    expect(by("s2")).toMatchObject({ correct: 3.5, total: 5, score_pct: 70, tier: "fragile" });
  });

  it("counts unanswered questions as wrong", () => {
    expect(by("s3")).toMatchObject({ correct: 1, total: 5, score_pct: 20, tier: "not_understood" });
  });

  it("never scores an absent student", () => {
    expect(results.map((r) => r.student_id).sort()).toEqual(["s1", "s2", "s3"]);
    expect(objectives.some((o) => o.student_id === "s4")).toBe(false);
  });

  it("records the error behind a wrong MCQ choice and a short answer below full credit", () => {
    expect(by("s2").errors.sort()).toEqual(["e1", "e2"]);
    expect(by("s1").errors).toEqual([]);
    // Unanswered questions carry no error (we do not know the wrong idea).
    expect(by("s3").errors).toEqual([]);
  });

  it("gives one objective row per participant and objective, for the report only", () => {
    expect(objectives).toHaveLength(3 * 2);
    const s2A = objectives.find((o) => o.student_id === "s2" && o.objective_key === "A")!;
    expect(s2A).toMatchObject({ score_pct: 50, tier: "fragile", misconception_group: "e1" });
  });

  it("ranks a student's errors by frequency, then by how common they are in the class", () => {
    const rs: ScoredResponse[] = [
      choice("q1", "a", 2), choice("q2", "a", 3), choice("q3", "a", 3), // a: e2, e3, e1
      choice("q1", "b", 3), choice("q2", "b", 3), // b: e3, e3
    ];
    const r = scoreQuiz({ participants: ["a", "b"], items, responses: rs, thresholds: T, errors }).results;
    // e3 appears 3 times in the class, so it leads a's tie of single errors.
    expect(r.find((x) => x.student_id === "a")!.errors[0]).toBe("e3");
    expect(r.find((x) => x.student_id === "b")!.errors).toEqual(["e3"]);
  });

  it("returns 0 % and no division by zero when every item was excluded", () => {
    const r = scoreQuiz({ participants: ["s1"], items: [], responses, thresholds: T, errors });
    expect(r.results[0]).toMatchObject({ score_pct: 0, total: 0, tier: "not_understood" });
    expect(r.objectives).toEqual([]);
  });
});

describe("item analysis", () => {
  it("scoreLookup treats a missing response or null score as 0", () => {
    const s = scoreLookup([{ item_id: "q1", student_id: "a", score: null }]);
    expect(s("q1", "a")).toBe(0);
    expect(s("q2", "a")).toBe(0);
  });

  it("discrimination is positive when strong students get the item and weak ones miss it", () => {
    const students = ["a", "b", "c", "d"];
    const right = new Set(["x|a", "x|b", "y|a", "y|b", "z|a", "z|b"]);
    const score = (i: string, s: string) => (right.has(`${i}|${s}`) ? 1 : 0);
    expect(discrimination("x", ["x", "y", "z"], students, score).d).toBe(1);
  });

  // 20 students; the strong half answer the good items right, a "trap" item is the reverse.
  const students = Array.from({ length: 20 }, (_, i) => `s${String(i).padStart(2, "0")}`);
  const strong = new Set(students.slice(0, 10));
  const quiz = [
    { id: "g1", objective_key: "A" },
    { id: "g2", objective_key: "A" },
    { id: "g3", objective_key: "B" },
    { id: "trap", objective_key: "B" },
    { id: "g4", objective_key: "B" },
    { id: "g5", objective_key: "A" },
  ];
  const score = (i: string, s: string) => (i === "trap" ? Number(!strong.has(s)) : Number(strong.has(s)));

  it("excludes an item that strong students miss", () => {
    const out = itemsToExclude(quiz, students, score);
    expect(out.map((o) => [o.item.id, o.kind])).toEqual([["trap", "ambiguous"]]);
  });

  it(`does nothing below ${ITEM_ANALYSIS_MIN_N} participants`, () => {
    expect(itemsToExclude(quiz, students.slice(0, ITEM_ANALYSIS_MIN_N - 1), score)).toEqual([]);
  });

  it("never removes the last item of an objective", () => {
    const two = [{ id: "g1", objective_key: "A" }, { id: "trap", objective_key: "B" }, { id: "g2", objective_key: "A" }];
    expect(itemsToExclude(two, students, score)).toEqual([]);
  });

  it("excludes at most a third of the items", () => {
    const traps = ["t1", "t2", "t3", "t4"].map((id) => ({ id, objective_key: "B" }));
    const many = [...quiz.filter((q) => q.id !== "trap"), ...traps];
    const sc = (i: string, s: string) => (i.startsWith("t") ? Number(!strong.has(s)) : Number(strong.has(s)));
    expect(itemsToExclude(many, students, sc).length).toBe(Math.floor(many.length / 3));
  });
});

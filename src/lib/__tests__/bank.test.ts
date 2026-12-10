import { describe, expect, it } from "vitest";
import {
  adoptBankItem,
  applyReuse,
  bankLanguages,
  buildBank,
  eligibility,
  groupKey,
  isEarlierYear,
  normalizeMisconceptions,
  pickBankLanguage,
  schoolYearStart,
  selectCandidates,
  type AnswerStats,
  type BankInput,
  type BankItem,
  type BankSession,
  type BankTarget,
} from "@/lib/bank-core";

const NOW = new Date("2027-01-20T12:00:00Z");

const session = (id: string, over: Partial<BankSession> = {}): BankSession => ({
  id,
  section_id: "classA",
  status: "closed",
  created_at: "2026-11-10T10:00:00Z",
  slide_from: 1,
  slide_to: 10,
  language: "fr",
  teacher_language: "fr",
  errors: [
    { key: "e1", label: "Croit que X", short: "X" },
    { key: "e2", label: "Croit que Y", short: "Y" },
    { key: "e3", label: "Croit que Z", short: "Z" },
  ],
  archived: null,
  ...over,
});

const item = (id: string, sessionId: string, over: Partial<BankItem> = {}): BankItem => ({
  id,
  session_id: sessionId,
  type: "mcq",
  prompt: "Pourquoi les Européens cherchent-ils une route vers l'Asie ?",
  options: ["Pour les épices", "Pour fuir", "Pour l'or d'Afrique", "Par hasard"],
  correct_option: 0,
  misconceptions: [
    { option: 1, misconception: "m1", error_key: "e1" },
    { option: 2, misconception: "m2", error_key: "e2" },
    { option: 3, misconception: "m3", error_key: "e3" },
  ],
  rubric: null,
  explanation: "Parce que…",
  source_slides: [3, 4],
  is_spaced_review: false,
  excluded: false,
  checker_passed: true,
  bank_hidden: false,
  ...over,
});

/** n answers, `right` of them right, the wrong ones spread over options 1–3. */
const stats = (n: number, right: number, choices?: number[]): AnswerStats => {
  const wrong = n - right;
  return { answered: n, score_sum: right, choices: choices ?? [right, Math.ceil(wrong / 3), Math.floor(wrong / 3), wrong - Math.ceil(wrong / 3) - Math.floor(wrong / 3)] };
};

function bank(over: Partial<BankInput> & { items: BankItem[]; sessions: BankSession[] }) {
  return buildBank({ stats: new Map(), badItems: new Set(), wrongFeedback: new Set(), ...over });
}

const target = (over: Partial<BankTarget> = {}): BankTarget => ({
  sectionId: "classB",
  language: "fr",
  teacherLanguage: "fr",
  from: 1,
  to: 8,
  crossClass: true,
  now: NOW,
  ...over,
});

describe("groupKey", () => {
  it("treats the same text with other case and spacing as one question", () => {
    expect(groupKey("mcq", "  Pourquoi   les Européens ?")).toBe(groupKey("mcq", "pourquoi les européens ?"));
    expect(groupKey("mcq", "Q")).not.toBe(groupKey("short", "Q"));
  });
});

describe("normalizeMisconceptions", () => {
  it("reads the array form and the older index → text form", () => {
    expect(normalizeMisconceptions([{ option: 2, misconception: "x", error_key: "e1" }])).toEqual([{ option: 2, misconception: "x", error_key: "e1" }]);
    expect(normalizeMisconceptions({ "1": "a", "3": "b" })).toEqual([
      { option: 1, misconception: "a" },
      { option: 3, misconception: "b" },
    ]);
    expect(normalizeMisconceptions(null)).toEqual([]);
  });
});

describe("school year", () => {
  it("starts on 1 August", () => {
    expect(schoolYearStart(NOW).toISOString().slice(0, 10)).toBe("2026-08-01");
    expect(schoolYearStart(new Date("2026-09-02T00:00:00Z")).toISOString().slice(0, 10)).toBe("2026-08-01");
  });
  it("a quiz is from an earlier year if its year was closed or it predates 1 August", () => {
    expect(isEarlierYear(session("s"), NOW)).toBe(false);
    expect(isEarlierYear(session("s", { archived: {} }), NOW)).toBe(true);
    expect(isEarlierYear(session("s", { created_at: "2026-05-01T00:00:00Z" }), NOW)).toBe(true);
  });
});

describe("buildBank quality", () => {
  it("does not reuse a question with fewer than 8 answers", () => {
    const [g] = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", stats(7, 4)]]) });
    expect(g.quality).toEqual(["few_answers"]);
  });

  it("pools the answers of every copy of a question (copied to another class)", () => {
    const [g] = bank({
      sessions: [session("s1"), session("s2", { section_id: "classC", created_at: "2026-11-11T10:00:00Z" })],
      items: [item("i1", "s1"), item("i2", "s2", { prompt: "pourquoi les Européens  cherchent-ils une route vers l'Asie ?" })],
      stats: new Map([
        ["i1", stats(5, 3)],
        ["i2", stats(5, 4)],
      ]),
    });
    expect(g.answered).toBe(10);
    expect(g.pCorrect).toBeCloseTo(0.7);
    expect(g.uses).toBe(2);
    expect(g.quality).toEqual([]);
    // The most recent copy stands for the question.
    expect(g.item.id).toBe("i2");
  });

  it("flags a doubtful key from the answers, or from a bad_item flag kept after year end", () => {
    const [a] = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", stats(10, 3, [3, 5, 1, 1])]]) });
    expect(a.quality).toContain("doubtful_key");
    const [b] = bank({
      sessions: [session("s1", { archived: { i1: { answered: 20, score_sum: 12 } } })],
      items: [item("i1", "s1")],
      badItems: new Set(["i1"]),
    });
    expect(b.answered).toBe(20);
    expect(b.quality).toEqual(["doubtful_key"]);
  });

  it("trusts a key the teacher checked (« Traité »), until a later copy trips the rule again", () => {
    const doubt = stats(10, 4, [4, 5, 1, 0]);
    const one = { sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", doubt]]) };
    expect(bank(one)[0].quality).toContain("doubtful_key");
    expect(bank({ ...one, keyChecked: new Set(["i1"]) })[0].quality).toEqual([]);
    // Same question in a later quiz, same pattern, flag not handled yet: doubtful again.
    const two = {
      sessions: [session("s1"), session("s2", { created_at: "2026-12-01T00:00:00Z" })],
      items: [item("i1", "s1"), item("i2", "s2")],
      stats: new Map([["i1", doubt], ["i2", doubt]]),
      keyChecked: new Set(["i1"]),
    };
    expect(bank({ ...two, badItems: new Set(["i2"]) })[0].quality).toContain("doubtful_key");
  });

  it("refuses too easy and too hard questions", () => {
    const easy = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", stats(20, 19)]]) });
    const hard = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", stats(20, 4)]]) });
    expect(easy[0].quality).toEqual(["too_easy"]);
    expect(hard[0].quality).toEqual(["too_hard"]);
  });

  it("refuses excluded, unverified, spaced-review and « Problème » questions", () => {
    const s = new Map([["i1", stats(20, 12)]]);
    expect(bank({ sessions: [session("s1")], items: [item("i1", "s1", { excluded: true })], stats: s })[0].quality).toContain("excluded");
    expect(bank({ sessions: [session("s1")], items: [item("i1", "s1", { checker_passed: false })], stats: s })[0].quality).toContain("unverified");
    expect(bank({ sessions: [session("s1")], items: [item("i1", "s1", { is_spaced_review: true })], stats: s })[0].quality).toContain("spaced_review");
    expect(bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: s, wrongFeedback: new Set(["i1"]) })[0].quality).toContain("teacher_problem");
  });

  it("a question hidden on one copy is hidden on all, so it never comes back through a copy", () => {
    const groups = bank({
      sessions: [session("s1"), session("s2", { section_id: "classC" })],
      items: [item("i1", "s1", { bank_hidden: true }), item("i2", "s2")],
      stats: new Map([
        ["i1", stats(10, 6)],
        ["i2", stats(10, 6)],
      ]),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].quality).toContain("hidden");
    expect(selectCandidates(groups, target(), 8)).toEqual([]);
  });

  it("ignores failed preparations and counts answers of closed quizzes only", () => {
    const groups = bank({
      sessions: [session("s1", { status: "failed" }), session("s2", { status: "ready" })],
      items: [item("i1", "s1"), item("i2", "s2")],
      stats: new Map([["i1", stats(20, 12)]]),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].answered).toBe(0);
  });
});

describe("eligibility for a new quiz", () => {
  const good = new Map([["i1", stats(20, 13)]]);

  it("never offers a question this class already had this year", () => {
    const [g] = bank({ sessions: [session("s1", { section_id: "classB" })], items: [item("i1", "s1")], stats: good });
    expect(eligibility(g, target())).toEqual(["seen_by_class"]);
  });

  it("not even when another copy is from an earlier year", () => {
    const [g] = bank({
      sessions: [session("s0", { archived: { i0: { answered: 20, score_sum: 13 } } }), session("s1", { section_id: "classB", status: "ready" })],
      items: [item("i0", "s0"), item("i1", "s1")],
    });
    expect(eligibility(g, target())).toEqual(["seen_by_class"]);
  });

  it("offers this year's questions of other classes only when cross-class reuse is on", () => {
    const [g] = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: good });
    expect(eligibility(g, target({ crossClass: true }))).toEqual([]);
    expect(eligibility(g, target({ crossClass: false }))).toEqual(["same_year_other_class"]);
  });

  it("offers earlier years' questions, the class's own included, even with cross-class off", () => {
    const [g] = bank({
      sessions: [session("s0", { section_id: "classB", archived: { i0: { answered: 20, score_sum: 13 } } })],
      items: [item("i0", "s0")],
    });
    expect(eligibility(g, target({ crossClass: false }))).toEqual([]);
  });

  it("requires the same languages and slides inside today's range", () => {
    const [g] = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: good });
    expect(eligibility(g, target({ language: "en" }))).toEqual(["language"]);
    expect(eligibility(g, target({ teacherLanguage: "en" }))).toEqual(["language"]);
    expect(eligibility(g, target({ from: 4, to: 9 }))).toEqual(["outside_slides"]);
  });

  it("uses the earlier quiz's range when the question lists no slide", () => {
    const [g] = bank({ sessions: [session("s1", { slide_from: 2, slide_to: 6 })], items: [item("i1", "s1", { source_slides: [] })], stats: good });
    expect(eligibility(g, target({ from: 1, to: 6 }))).toEqual([]);
    expect(eligibility(g, target({ from: 3, to: 6 }))).toEqual(["outside_slides"]);
  });
});

describe("selectCandidates", () => {
  it("keeps good, eligible questions, those closest to 65 % first", () => {
    const sessions = [session("s1")];
    const items = [
      item("a", "s1", { prompt: "A ?" }),
      item("b", "s1", { prompt: "B ?" }),
      item("c", "s1", { prompt: "C ?" }),
      item("d", "s1", { prompt: "D ?" }),
    ];
    const groups = bank({
      sessions,
      items,
      stats: new Map([
        ["a", stats(20, 18)], // 90 %
        ["b", stats(20, 13)], // 65 %
        ["c", stats(20, 19)], // 95 %: too easy
        ["d", stats(4, 2)], // too few answers
      ]),
    });
    expect(selectCandidates(groups, target(), 8).map((g) => g.item.id)).toEqual(["b", "a"]);
  });

  it("offers at most twice the quiz length (16 at most)", () => {
    const items = Array.from({ length: 30 }, (_, k) => item(`i${k}`, "s1", { prompt: `Q${k} ?` }));
    const groups = bank({ sessions: [session("s1")], items, stats: new Map(items.map((i) => [i.id, stats(20, 12)])) });
    expect(selectCandidates(groups, target(), 3)).toHaveLength(6);
    expect(selectCandidates(groups, target(), 12)).toHaveLength(16);
  });
});

describe("applyReuse", () => {
  const slot = (reuse?: string, type: "mcq" | "short" = "mcq") => ({ objective_key: "o1", type, error_keys: ["e1"], ...(reuse ? { reuse } : {}) });
  const ids = new Map<string, "mcq" | "short">([
    ["B1", "mcq"],
    ["B2", "mcq"],
    ["B3", "short"],
    ["B4", "mcq"],
  ]);

  it("keeps at most half of the quiz from the bank", () => {
    const out = applyReuse([slot("B1"), slot("B2"), slot("B4"), slot(), slot(), slot()], ids, 6, 1);
    expect(out.filter((s) => s.reuse).map((s) => s.reuse)).toEqual(["B1", "B2", "B4"]);
    const out5 = applyReuse([slot("B1"), slot("B2"), slot("B4"), slot(), slot()], ids, 5, 1);
    expect(out5.filter((s) => s.reuse)).toHaveLength(2);
  });

  it("drops unknown and repeated ids", () => {
    const out = applyReuse([slot("B9"), slot("B1"), slot("B1"), slot(), slot(), slot()], ids, 6, 1);
    expect(out.map((s) => s.reuse ?? null)).toEqual([null, "B1", null, null, null, null]);
    expect("reuse" in out[0]).toBe(false);
  });

  it("gives a kept question its own type, within the quiz's short-answer count", () => {
    const out = applyReuse([slot("B3", "mcq"), slot(), slot(), slot()], ids, 4, 1);
    expect(out[0]).toMatchObject({ reuse: "B3", type: "short" });
    const none = applyReuse([slot("B3"), slot(), slot(), slot()], ids, 4, 0);
    expect(none[0].reuse).toBeUndefined();
  });
});

describe("adoptBankItem", () => {
  const [g] = bank({ sessions: [session("s1")], items: [item("i1", "s1")], stats: new Map([["i1", stats(20, 13)]]) });
  const catalogue = [
    { key: "e1", label: "Nouvelle erreur 1" },
    { key: "e2", label: "Croit que Y" },
  ];

  it("takes the new catalogue's keys the plan gave, in the order of the wrong options", () => {
    const { item: it, addErrors } = adoptBankItem(g, { objective_key: "o2", type: "mcq", error_keys: ["e2", "e1", "e1"] }, catalogue, "B1");
    expect(it.objective_key).toBe("o2");
    expect(it.misconceptions?.map((m) => [m.option, m.error_key])).toEqual([
      [1, "e2"],
      [2, "e1"],
      [3, "e1"],
    ]);
    expect(addErrors).toEqual([]);
    expect(it.prompt).toBe(g.item.prompt);
    expect(it.correct_option).toBe(0);
    expect(it.is_spaced_review).toBe(false);
  });

  it("brings the earlier error along where the plan gave none, reusing a same-label entry", () => {
    const { item: it, addErrors } = adoptBankItem(g, { objective_key: "o2", type: "mcq", error_keys: ["e1", "zz"] }, catalogue, "B1");
    // Option 1 → e1 (given); option 2 (old e2 "Croit que Y") → same label already in the catalogue; option 3 → imported.
    expect(it.misconceptions?.map((m) => m.error_key)).toEqual(["e1", "e2", "B1.e3"]);
    expect(addErrors).toEqual([{ key: "B1.e3", label: "Croit que Z", short: "Z", objective_key: "o2" }]);
  });

  it("leaves the key empty for a question from before the error catalogue", () => {
    const [old] = bank({
      sessions: [session("s1", { errors: [] })],
      items: [item("i1", "s1", { misconceptions: normalizeMisconceptions({ "1": "a", "2": "b", "3": "c" }) })],
    });
    const { item: it, addErrors } = adoptBankItem(old, { objective_key: "o1", type: "mcq", error_keys: [] }, [], "B2");
    expect(it.misconceptions?.map((m) => m.error_key)).toEqual(["", "", ""]);
    expect(addErrors).toEqual([]);
  });

  it("keeps a short answer's rubric", () => {
    const rubric = { expected: "Les épices", full_credit: "…", partial_credit: "…" };
    const [s] = bank({ sessions: [session("s1")], items: [item("i1", "s1", { type: "short", options: null, correct_option: null, misconceptions: [], rubric })] });
    const { item: it } = adoptBankItem(s, { objective_key: "o1", type: "short", error_keys: [] }, [], "B1");
    expect(it.rubric).toEqual(rubric);
    expect(it.options).toBeUndefined();
  });
});

describe("bank languages", () => {
  const groups = bank({
    sessions: [session("fr1"), session("es1", { language: "es" }), session("fr2")],
    items: [
      item("a", "fr1", { prompt: "Question A" }),
      item("b", "fr2", { prompt: "Question B" }),
      item("c", "es1", { prompt: "¿Pregunta C?" }),
    ],
  });

  it("counts the bank's questions per students' language, most first", () => {
    expect(bankLanguages(groups)).toEqual([
      { code: "fr", count: 2 },
      { code: "es", count: 1 },
    ]);
  });

  it("lists the language asked for, else the classes' language, else the largest", () => {
    const langs = bankLanguages(groups);
    expect(pickBankLanguage(langs, "es", ["fr"])).toBe("es");
    expect(pickBankLanguage(langs, "de", ["es", "es", "fr"])).toBe("es");
    expect(pickBankLanguage(langs, null, ["en"])).toBe("fr");
    expect(pickBankLanguage([], null, ["fr"])).toBeNull();
  });

  it("never offers a question of another language to a quiz", () => {
    const es = groups.find((g) => g.item.id === "c")!;
    expect(eligibility(es, target())).toContain("language");
  });
});

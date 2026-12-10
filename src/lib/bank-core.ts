import { doubtfulKey, EASY, HARD, MIN_N } from "@/lib/item-audit";

/*
 * Question bank rules (pure, deterministic; tests in __tests__/bank.test.ts).
 *
 * The bank is not a copy of questions: it is every question of a unit's
 * earlier quizzes, grouped by its text, so that a question copied to another
 * class or reused by a later quiz counts once, with the answers of all its
 * copies. Whether a question may be offered again is decided here, never by a
 * model, in two parts:
 *
 *   quality      from its answers and flags, the same for every class
 *   eligibility  for one new quiz: language, slides, who already saw it
 *
 * The plan step (lib/ai/prepare.ts) then chooses among the eligible ones.
 */

/** Below this many answers (all copies together), a question is not judged, so not reused. */
export const MIN_ANSWERS = MIN_N;
/** At most this share of a quiz is taken from the bank; the rest is written for today's lesson. */
export const MAX_REUSE_SHARE = 0.5;

export type BankMisconception = { option: number; misconception: string; error_key?: string };
export type BankError = { key: string; label: string; short?: string; objective_key?: string };

export type BankSession = {
  id: string;
  section_id: string;
  status: string;
  created_at: string;
  slide_from: number;
  slide_to: number;
  /** Students' language and the teacher's language the quiz was written in. */
  language: string;
  teacher_language: string;
  errors: BankError[];
  /** Year closed: per-question answers kept in archive_stats (no per-option counts). */
  archived: Record<string, { answered: number; score_sum: number }> | null;
};

export type BankItem = {
  id: string;
  session_id: string;
  type: "mcq" | "short";
  prompt: string;
  options: string[] | null;
  correct_option: number | null;
  misconceptions: BankMisconception[];
  rubric: unknown;
  explanation: string | null;
  source_slides: number[];
  is_spaced_review: boolean;
  excluded: boolean;
  checker_passed: boolean | null;
  bank_hidden: boolean;
};

export type AnswerStats = { answered: number; score_sum: number; choices: number[] | null };

export type BankInput = {
  sessions: BankSession[];
  items: BankItem[];
  /** Live answers per item id (closed quizzes). */
  stats: Map<string, AnswerStats>;
  /** Items with a doubtful-key flag raised at close (kept after year end). */
  badItems: Set<string>;
  /**
   * Items whose doubtful-key flags the teacher all marked « Traité »: the key
   * was checked. The rule cannot tell a wrong key from a wrong idea most of
   * the class shares, and the question that exposes such an idea is one worth
   * asking again.
   */
  keyChecked?: Set<string>;
  /** Items the teacher marked « Problème ». */
  wrongFeedback: Set<string>;
};

export type QualityReason =
  | "hidden"
  | "few_answers"
  | "doubtful_key"
  | "too_easy"
  | "too_hard"
  | "excluded"
  | "unverified"
  | "teacher_problem"
  | "spaced_review";

export type EligibilityReason = "language" | "outside_slides" | "seen_by_class" | "same_year_other_class";

export type BankCopy = { item: BankItem; session: BankSession };

export type BankGroup = {
  key: string;
  /** The most recent copy given to students (its text is the latest, after any edit). */
  item: BankItem;
  session: BankSession;
  copies: BankCopy[];
  /** Answers over all closed copies. */
  answered: number;
  pCorrect: number | null;
  /** Number of quizzes it was in (all classes, all years). */
  uses: number;
  quality: QualityReason[];
};

/** Same question = same type and same text, whatever the case and spacing. */
export function groupKey(type: string, prompt: string) {
  return `${type}:${prompt.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim()}`;
}

/** misconceptions are an array in quizzes written since the error catalogue, an index → text object before. */
export function normalizeMisconceptions(raw: unknown): BankMisconception[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((m): m is BankMisconception => !!m && typeof m === "object" && typeof (m as BankMisconception).option === "number")
      .map((m) => ({ option: m.option, misconception: String(m.misconception ?? ""), ...(m.error_key ? { error_key: String(m.error_key) } : {}) }));
  }
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([k]) => /^\d+$/.test(k))
      .map(([k, v]) => ({ option: Number(k), misconception: String(v) }));
  }
  return [];
}

/** First day of the school year that contains `now` (1 August). */
export function schoolYearStart(now: Date) {
  const y = now.getUTCMonth() >= 7 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return new Date(Date.UTC(y, 7, 1));
}

/** A quiz of an earlier school year: its year was closed, or it was created before this year began. */
export function isEarlierYear(s: BankSession, now: Date) {
  return s.archived !== null || Date.parse(s.created_at) < schoolYearStart(now).getTime();
}

/** Group the unit's questions and judge each group's quality. */
export function buildBank(input: BankInput): BankGroup[] {
  const sessions = new Map(input.sessions.map((s) => [s.id, s]));
  const groups = new Map<string, BankCopy[]>();
  for (const item of input.items) {
    const session = sessions.get(item.session_id);
    if (!session || session.status === "failed" || session.status === "generating") continue;
    const key = groupKey(item.type, item.prompt);
    groups.set(key, [...(groups.get(key) ?? []), { item, session }]);
  }

  return [...groups.entries()].map(([key, copies]) => {
    copies.sort((a, b) => b.session.created_at.localeCompare(a.session.created_at));
    const given = copies.filter((c) => c.session.status === "closed");
    const rep = given[0] ?? copies[0];
    let answered = 0;
    let scoreSum = 0;
    let keyDoubt = false;
    for (const c of given) {
      const kept = c.session.archived?.[c.item.id];
      const live = input.stats.get(c.item.id);
      const n = kept ? kept.answered : (live?.answered ?? 0);
      answered += n;
      scoreSum += kept ? kept.score_sum : (live?.score_sum ?? 0);
      // A copy the teacher checked no longer counts against the key, by its flag or by its answers;
      // a later copy that trips the rule again raises a new flag, to check again.
      if (input.keyChecked?.has(c.item.id)) continue;
      if (input.badItems.has(c.item.id)) keyDoubt = true;
      if (!kept && live?.choices && c.item.type === "mcq" && doubtfulKey(live.choices, c.item.correct_option, n)) keyDoubt = true;
    }
    const pCorrect = answered ? scoreSum / answered : null;

    const quality: QualityReason[] = [];
    if (copies.some((c) => c.item.bank_hidden)) quality.push("hidden");
    if (copies.some((c) => c.item.is_spaced_review)) quality.push("spaced_review");
    if (copies.some((c) => input.wrongFeedback.has(c.item.id))) quality.push("teacher_problem");
    if (keyDoubt) quality.push("doubtful_key");
    if (given.some((c) => c.item.excluded)) quality.push("excluded");
    if (rep.item.checker_passed === false) quality.push("unverified");
    if (answered < MIN_ANSWERS) quality.push("few_answers");
    else if (pCorrect !== null && pCorrect >= EASY) quality.push("too_easy");
    else if (pCorrect !== null && pCorrect <= HARD) quality.push("too_hard");

    return { key, item: rep.item, session: rep.session, copies, answered, pCorrect, uses: copies.length, quality };
  });
}

/** The students' languages the bank's questions are in, most questions first (ties: code order). */
export function bankLanguages(groups: BankGroup[]): { code: string; count: number }[] {
  const n = new Map<string, number>();
  for (const g of groups) n.set(g.session.language, (n.get(g.session.language) ?? 0) + 1);
  return [...n.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/**
 * The language the bank page lists (one at a time: a question is only ever
 * reused in a quiz of its own language). The one asked for if the bank has
 * it, else the language most of the level's classes work in, else the
 * bank's largest; null for an empty bank.
 */
export function pickBankLanguage(langs: { code: string }[], asked: string | null | undefined, classLanguages: string[]): string | null {
  const has = (c: string | null | undefined) => !!c && langs.some((l) => l.code === c);
  if (has(asked)) return asked as string;
  const byClasses = new Map<string, number>();
  for (const c of classLanguages) byClasses.set(c, (byClasses.get(c) ?? 0) + 1);
  const fromClasses = [...byClasses.entries()].filter(([c]) => has(c)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return fromClasses?.[0] ?? langs[0]?.code ?? null;
}

export type BankTarget = {
  sectionId: string;
  language: string;
  teacherLanguage: string;
  from: number;
  to: number;
  /** Also offer questions given this school year in the level's other classes. */
  crossClass: boolean;
  now: Date;
};

/** Why this question cannot go in this new quiz (empty: it can). */
export function eligibility(g: BankGroup, t: BankTarget): EligibilityReason[] {
  const out: EligibilityReason[] = [];
  if (g.session.language !== t.language || g.session.teacher_language !== t.teacherLanguage) out.push("language");
  const slides = g.item.source_slides.length ? g.item.source_slides : [g.session.slide_from, g.session.slide_to];
  if (!slides.every((n) => n >= t.from && n <= t.to)) out.push("outside_slides");
  // This class's students already had it (or will: a quiz not yet given), this year.
  if (g.copies.some((c) => c.session.section_id === t.sectionId && !isEarlierYear(c.session, t.now))) out.push("seen_by_class");
  else if (!t.crossClass && !g.copies.some((c) => isEarlierYear(c.session, t.now))) out.push("same_year_other_class");
  return out;
}

/** Questions that worked best to tell students apart first: success near 65 %, then the most answers. */
function rank(a: BankGroup, b: BankGroup) {
  const d = (g: BankGroup) => Math.abs((g.pCorrect ?? 0) - 0.65);
  return d(a) - d(b) || b.answered - a.answered;
}

/** The bank questions offered to the plan of a new quiz, best first. */
export function selectCandidates(groups: BankGroup[], t: BankTarget, itemCount: number): BankGroup[] {
  const limit = Math.min(16, Math.max(4, 2 * itemCount));
  return groups
    .filter((g) => !g.quality.length && !eligibility(g, t).length)
    .sort(rank)
    .slice(0, limit);
}

// ---------------------------------------------------------------- after the plan

export type PlanSlot = { objective_key: string; type: "mcq" | "short"; error_keys: string[]; reuse?: string };

/** How many questions of a quiz may come from the bank. */
export const maxReuse = (count: number) => Math.floor(count * MAX_REUSE_SHARE);

/**
 * Keep the plan's bank choices that hold: a known id, each used once, no more
 * than the cap, and within the quiz's mcq / short counts (a kept question's
 * type cannot change). A slot whose choice does not hold is written anew.
 */
export function applyReuse<T extends PlanSlot>(slots: T[], ids: Map<string, "mcq" | "short">, count: number, shortCount: number): T[] {
  const cap = maxReuse(count);
  const used = new Set<string>();
  const left = { mcq: count - shortCount, short: shortCount };
  let n = 0;
  return slots.map((s) => {
    const { reuse, ...rest } = s;
    const type = reuse ? ids.get(reuse) : undefined;
    if (!reuse || !type || used.has(reuse) || n >= cap || left[type] <= 0) return rest as T;
    used.add(reuse);
    left[type]--;
    n++;
    return { ...rest, type, reuse } as T;
  });
}

export type AdoptedItem = {
  objective_key: string;
  type: "mcq" | "short";
  prompt: string;
  options?: string[];
  correct_option?: number;
  misconceptions?: { option: number; misconception: string; error_key: string }[];
  rubric?: { expected: string; full_credit: string; partial_credit: string };
  explanation: string;
  source_slides: number[];
  is_spaced_review: boolean;
};

/**
 * A bank question as an item of the new quiz. Its wrong options keep their
 * error: the plan names, in the order of the wrong options, the new
 * catalogue's key for each; where it did not (or named an unknown key), the
 * earlier quiz's error is added to the new catalogue, so practice can still
 * group students by it.
 */
export function adoptBankItem(
  g: BankGroup,
  slot: PlanSlot,
  catalogue: BankError[],
  ref: string,
): { item: AdoptedItem; addErrors: BankError[] } {
  const it = g.item;
  const addErrors: BankError[] = [];
  const known = new Set(catalogue.map((e) => e.key));
  const wrong = [...it.misconceptions].filter((m) => m.option !== it.correct_option).sort((a, b) => a.option - b.option);
  const misconceptions = wrong.map((m, k) => {
    const mapped = slot.error_keys[k];
    if (mapped && known.has(mapped)) return { ...m, error_key: mapped };
    const old = m.error_key ? g.session.errors.find((e) => e.key === m.error_key) : undefined;
    if (!old) return { ...m, error_key: "" };
    const same = [...catalogue, ...addErrors].find((e) => e.label.trim() === old.label.trim());
    if (same) return { ...m, error_key: same.key };
    const key = `${ref}.${old.key}`;
    addErrors.push({ key, label: old.label, short: old.short ?? old.label, objective_key: slot.objective_key });
    return { ...m, error_key: key };
  });
  const rubric = it.rubric as AdoptedItem["rubric"] | null;
  return {
    item: {
      objective_key: slot.objective_key,
      type: it.type,
      prompt: it.prompt,
      ...(it.type === "mcq" ? { options: it.options ?? [], correct_option: it.correct_option ?? 0, misconceptions } : {}),
      ...(it.type === "short" && rubric ? { rubric } : {}),
      explanation: it.explanation ?? "",
      source_slides: it.source_slides,
      is_spaced_review: false,
    },
    addErrors,
  };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { errorIndex } from "@/lib/errors";
import { teacherDict } from "@/lib/i18n/teacher";
import { practiceStatus } from "@/lib/exercises/status";
import { meaningfulText } from "@/lib/materials/text";
import type { Database, Json } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/** A review item's link to the earlier error it re-tests. */
export type ReviewOf = { session_id: string; error_key: string };

export type ReviewCandidate = {
  session_id: string;
  session_date: string;
  error_key: string;
  label: string;
  short: string;
  /** Students who made this error in that quiz. */
  count: number;
  /** The questions of that quiz that revealed it: what was asked, right answer, the wrong answer. */
  evidence: { prompt: string; correct: string; wrong: string }[];
  /** Already re-tested by a review question of a later quiz: answers right / answers. */
  retested: { right: number; total: number } | null;
};

/**
 * Errors not re-tested yet first (most students first), then those a later
 * quiz already re-tested. Without this the form pre-ticked, quiz after quiz,
 * an error the class had already fixed (8A stress test: 15/18 right, asked again).
 */
export function orderCandidates<C extends { count: number; session_date: string; retested: { right: number; total: number } | null }>(list: C[]): C[] {
  return [...list].sort(
    (a, b) => Number(Boolean(a.retested)) - Number(Boolean(b.retested)) || b.count - a.count || b.session_date.localeCompare(a.session_date),
  );
}

/** Quizzes looked back on for review. */
const LOOKBACK = 2;

/**
 * The class's most frequent errors in its last closed quizzes, candidates
 * for targeted review. Most students first.
 */
export async function reviewCandidates(db: Client, sectionId: string, limit = 8): Promise<ReviewCandidate[]> {
  const { data: sessions } = await db
    .from("sessions")
    .select("id, created_at, errors, items(id, type, prompt, options, correct_option, rubric, misconceptions, objective_key, is_spaced_review, excluded, review_of), quiz_results(errors)")
    .eq("section_id", sectionId)
    .eq("status", "closed")
    .order("created_at", { ascending: false })
    .limit(LOOKBACK);
  // Review questions of these quizzes, and their answers: which earlier errors were already re-tested.
  const reviewItems = (sessions ?? []).flatMap((s) => s.items.flatMap((i) => (reviewOf(i.review_of) ? [{ id: i.id, of: reviewOf(i.review_of)! }] : [])));
  const { data: reviewAnswers } = reviewItems.length
    ? await db.from("responses").select("item_id, score").in("item_id", reviewItems.map((i) => i.id))
    : { data: [] as { item_id: string; score: number | null }[] };
  const retested = new Map<string, { right: number; total: number }>();
  for (const it of reviewItems) {
    const k = `${it.of.session_id}|${it.of.error_key}`;
    const r = retested.get(k) ?? { right: 0, total: 0 };
    for (const a of (reviewAnswers ?? []).filter((x) => x.item_id === it.id)) {
      r.total++;
      if (Number(a.score) >= 1) r.right++;
    }
    retested.set(k, r);
  }
  const out: ReviewCandidate[] = [];
  for (const s of sessions ?? []) {
    const items = s.items.filter((i) => !i.is_spaced_review && !i.excluded);
    const idx = errorIndex(s.errors, items);
    const counts = new Map<string, number>();
    for (const r of s.quiz_results) for (const k of new Set(r.errors)) counts.set(k, (counts.get(k) ?? 0) + 1);
    for (const [key, count] of counts) {
      const evidence = items
        .filter((i) => i.type === "mcq")
        .flatMap((i) => {
          const options = (i.options as string[] | null) ?? [];
          return options
            .map((o, k) => ({ o, k }))
            .filter(({ k }) => k !== i.correct_option && idx.keyOf(i, k) === key)
            .map(({ o }) => ({ prompt: i.prompt, correct: options[i.correct_option ?? 0] ?? "", wrong: o }));
        })
        .slice(0, 3);
      out.push({
        session_id: s.id,
        session_date: s.created_at,
        error_key: key,
        label: idx.label(key),
        short: idx.short(key),
        count,
        evidence,
        retested: retested.get(`${s.id}|${key}`) ?? null,
      });
    }
  }
  return orderCandidates(out).slice(0, limit);
}

export const reviewOf = (j: Json | null): ReviewOf | null => {
  const r = j as ReviewOf | null;
  return r?.session_id && r.error_key ? r : null;
};

/**
 * Text of the slides behind the earlier quizzes (cleaned), so review
 * questions can use another example from the same lesson and be checked
 * against it.
 */
export async function earlierLessonText(db: Client, sessionIds: string[], maxChars = 12_000) {
  const { data: sessions } = await db.from("sessions").select("id, unit_id, slide_from, slide_to").in("id", sessionIds);
  const parts: string[] = [];
  for (const s of sessions ?? []) {
    const { data: slides } = await db
      .from("slides")
      .select("number, text, notes")
      .eq("unit_id", s.unit_id)
      .gte("number", s.slide_from)
      .lte("number", s.slide_to)
      .order("number");
    for (const sl of slides ?? []) {
      const text = meaningfulText(sl.text);
      if (text || sl.notes) parts.push(`[Diapo ${sl.number}] ${text.slice(0, 700)}${sl.notes ? `\nNotes : ${sl.notes.slice(0, 300)}` : ""}`);
    }
  }
  return parts.join("\n\n").slice(0, maxChars);
}

// ---------------------------------------------------------------- history

export type ErrorStatus = "fixed" | "persistent" | "not_retested";

export type StudentHistory = {
  quizzes: {
    session_id: string;
    date: string;
    title: string;
    pct: number | null;
    tier: string | null;
    absent: boolean;
    practice: { label: string; tone: "green" | "red" | "amber" | "grey" } | null;
  }[];
  errors: {
    session_id: string;
    date: string;
    key: string;
    label: string;
    short: string;
    status: ErrorStatus;
    /** Date of the review that settled it. */
    settledOn: string | null;
  }[];
  practice: { assigned: number; done: number; late: number; failedTwice: number };
};

/**
 * Every student's path through the class's closed quizzes: score, level,
 * practice, and each error with what later review questions showed.
 */
export async function classHistory(db: Client, sectionId: string, nowMs: number, lang = "fr"): Promise<Map<string, StudentHistory>> {
  const t = teacherDict(lang);
  const { data: sessions } = await db
    .from("sessions")
    .select(
      "id, created_at, slide_from, slide_to, errors, unit:units(title), items(id, type, correct_option, misconceptions, objective_key, is_spaced_review, excluded, review_of), quiz_results(student_id, score_pct, tier, tier_override, errors), session_absences(student_id), exercise_sets(assignments(student_id, status, round, optional, due_at, release_at, rechecks(round, passed, score_pct, answers)))",
    )
    .eq("section_id", sectionId)
    .eq("status", "closed")
    .order("created_at", { ascending: true });
  const list = sessions ?? [];

  // Answers to review items, to settle earlier errors.
  const reviewItems = list.flatMap((s) => s.items.filter((i) => reviewOf(i.review_of)).map((i) => ({ ...i, date: s.created_at })));
  const { data: reviewResponses } = reviewItems.length
    ? await db.from("responses").select("item_id, student_id, score").in("item_id", reviewItems.map((i) => i.id))
    : { data: [] as { item_id: string; student_id: string; score: number | null }[] };

  const { data: flags } = await db.from("flags").select("student_id, session_id, resolved_at").eq("kind", "recheck_failed").in("session_id", list.map((s) => s.id).concat("00000000-0000-0000-0000-000000000000"));

  const out = new Map<string, StudentHistory>();
  const get = (id: string) => {
    if (!out.has(id)) out.set(id, { quizzes: [], errors: [], practice: { assigned: 0, done: 0, late: 0, failedTwice: 0 } });
    return out.get(id)!;
  };
  const students = new Set(list.flatMap((s) => [...s.quiz_results.map((r) => r.student_id), ...s.session_absences.map((a) => a.student_id)]));

  for (const s of list) {
    const idx = errorIndex(s.errors, s.items);
    const title = `${s.unit?.title ?? "Quiz"}, ${t.common.slideRange(s.slide_from, s.slide_to)}`;
    for (const sid of students) {
      const r = s.quiz_results.find((x) => x.student_id === sid);
      const absent = s.session_absences.some((a) => a.student_id === sid);
      if (!r && !absent) continue;
      const assignments = s.exercise_sets.flatMap((e) => e.assignments).filter((a) => a.student_id === sid);
      const main = assignments.sort((a, b) => Number(a.optional) - Number(b.optional))[0];
      const seen = (flags ?? []).some((f) => f.student_id === sid && f.session_id === s.id && f.resolved_at);
      const h = get(sid);
      h.quizzes.push({
        session_id: s.id,
        date: s.created_at,
        title,
        pct: r ? Number(r.score_pct) : null,
        tier: r ? (r.tier_override ?? r.tier) : null,
        absent,
        practice: main ? practiceStatus(main, nowMs, seen, lang) : null,
      });
      for (const a of assignments.filter((a) => !a.optional)) {
        h.practice.assigned++;
        if (a.status === "completed") h.practice.done++;
        else if (a.due_at && Date.parse(a.due_at) < nowMs) h.practice.late++;
        if (a.rechecks.some((x) => x.round === 2 && x.passed === false)) h.practice.failedTwice++;
      }
      for (const key of r?.errors ?? []) {
        // Later review items that re-test this error, oldest first.
        const tests = reviewItems
          .filter((i) => {
            const ro = reviewOf(i.review_of)!;
            return ro.session_id === s.id && ro.error_key === key;
          })
          .map((i) => ({ date: i.date, score: (reviewResponses ?? []).find((x) => x.item_id === i.id && x.student_id === sid)?.score }))
          .filter((t) => t.score !== undefined && t.score !== null)
          .sort((a, b) => a.date.localeCompare(b.date));
        const last = tests.at(-1);
        h.errors.push({
          session_id: s.id,
          date: s.created_at,
          key,
          label: idx.label(key),
          short: idx.short(key),
          status: !last ? "not_retested" : Number(last.score) >= 1 ? "fixed" : "persistent",
          settledOn: last?.date ?? null,
        });
      }
    }
  }
  return out;
}

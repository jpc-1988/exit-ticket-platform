import type { SupabaseClient } from "@supabase/supabase-js";
import { sessionCostUsd } from "@/lib/ai/budget";
import { MODELS } from "@/lib/ai/models";
import { teacherDict } from "@/lib/i18n/teacher";
import { classHistory } from "@/lib/review";
import { auditItems, type ItemAudit } from "@/lib/item-audit";
import type { Database } from "@/lib/supabase/database.types";

export { auditItems, type ItemAudit, type ItemFlag } from "@/lib/item-audit";

type Client = SupabaseClient<Database>;

/*
 * Impact and quality figures for a set of classes. Plain counts computed in
 * code from what is stored (live rows, or sessions.archive_stats once the year
 * is closed); never a model. Read through RLS.
 */

type Archive = {
  participants: number;
  absent: number;
  avg_pct: number | null;
  tiers: Partial<Record<"passed" | "fragile" | "not_understood", number>>;
  items?: Record<string, { answered: number; score_sum: number }>;
  practice?: { mandatory_assigned: number; mandatory_completed: number; recheck1_passed: number; recheck2_passed: number; failed_twice: number };
};

export type Rate = { n: number; of: number };
export type QuizPoint = {
  session_id: string;
  section_id: string;
  date: string;
  title: string;
  participants: number;
  /** Students expected (class roll minus absences); null once archived. */
  expected: number | null;
  avg: number | null;
  notUnderstood: number | null;
  archived: boolean;
};

export type Impact = {
  quizzes: QuizPoint[];
  practice: { sent: number; r1: Rate; r2: Rate; failedTwice: number; passedAfterPractice: Rate };
  review: { fixed: number; persistent: number; top: { short: string; fixed: number; persistent: number }[] };
  participation: { answered: Rate; mandatoryDone: Rate; onTime: Rate };
  cost: { total: number; quizzes: number; perQuiz: number | null; perAnswer: number | null };
};

const quizTitle = (s: { unit: { title: string } | null; slide_from: number; slide_to: number }, lang: string) =>
  `${s.unit?.title ?? "Quiz"}, ${teacherDict(lang).common.slideRange(s.slide_from, s.slide_to)}`;

export async function impactReport(db: Client, sectionIds: string[], nowMs: number, lang: string): Promise<Impact> {
  const none = ["00000000-0000-0000-0000-000000000000"];
  const ids = sectionIds.length ? sectionIds : none;
  const [{ data: sessions }, { data: students }] = await Promise.all([
    db
      .from("sessions")
      .select(
        "id, section_id, status, created_at, closed_at, slide_from, slide_to, generation, brief, archive_stats, unit:units(title), quiz_results(score_pct, tier, tier_override), session_absences(student_id), exercise_sets(mandatory, assignments(status, optional, due_at, completed_at, rechecks(round, passed)))",
      )
      .in("section_id", ids)
      .order("created_at"),
    db.from("students").select("id, section_id").eq("active", true).in("section_id", ids),
  ]);
  const all = sessions ?? [];
  const closed = all.filter((s) => s.status === "closed");
  const roll = (sectionId: string) => (students ?? []).filter((s) => s.section_id === sectionId).length;

  const quizzes: QuizPoint[] = closed.map((s) => {
    const a = s.archive_stats as Archive | null;
    if (a) {
      const total = a.participants || 0;
      return {
        session_id: s.id,
        section_id: s.section_id,
        date: s.closed_at ?? s.created_at,
        title: quizTitle(s, lang),
        participants: total,
        expected: null,
        avg: a.avg_pct,
        notUnderstood: total ? ((a.tiers?.not_understood ?? 0) / total) * 100 : null,
        archived: true,
      };
    }
    const results = s.quiz_results;
    const n = results.length;
    const tier = (r: (typeof results)[number]) => r.tier_override ?? r.tier;
    return {
      session_id: s.id,
      section_id: s.section_id,
      date: s.closed_at ?? s.created_at,
      title: quizTitle(s, lang),
      participants: n,
      expected: Math.max(n, roll(s.section_id) - s.session_absences.length),
      avg: n ? results.reduce((x, r) => x + Number(r.score_pct), 0) / n : null,
      notUnderstood: n ? (results.filter((r) => tier(r) === "not_understood").length / n) * 100 : null,
      archived: false,
    };
  });

  // Practice → re-check (mandatory sets: two rounds, each ending with a 3-question re-check).
  const practice = { sent: 0, r1: { n: 0, of: 0 }, r2: { n: 0, of: 0 }, failedTwice: 0, passedAfterPractice: { n: 0, of: 0 } };
  const mandatoryDone = { n: 0, of: 0 };
  const onTime = { n: 0, of: 0 };
  for (const s of closed) {
    const a = s.archive_stats as Archive | null;
    if (a?.practice) {
      const p = a.practice;
      practice.sent += p.mandatory_assigned;
      practice.r1.n += p.recheck1_passed;
      practice.r2.n += p.recheck2_passed;
      practice.failedTwice += p.failed_twice;
      // Archived counts keep passes, not attempts: tried = passed at round 1 + went on to round 2.
      practice.r1.of += p.recheck1_passed + p.recheck2_passed + p.failed_twice;
      practice.r2.of += p.recheck2_passed + p.failed_twice;
      practice.passedAfterPractice.n += p.recheck1_passed + p.recheck2_passed;
      practice.passedAfterPractice.of += p.recheck1_passed + p.recheck2_passed + p.failed_twice;
      mandatoryDone.n += p.mandatory_completed;
      mandatoryDone.of += p.mandatory_assigned;
      continue;
    }
    for (const set of s.exercise_sets.filter((x) => x.mandatory)) {
      for (const as of set.assignments.filter((x) => !x.optional)) {
        practice.sent++;
        const r1 = as.rechecks.find((r) => r.round === 1 && r.passed !== null);
        const r2 = as.rechecks.find((r) => r.round === 2 && r.passed !== null);
        if (r1) {
          practice.r1.of++;
          if (r1.passed) practice.r1.n++;
        }
        if (r2) {
          practice.r2.of++;
          if (r2.passed) practice.r2.n++;
          else practice.failedTwice++;
        }
        if (r1?.passed || r2) {
          practice.passedAfterPractice.of++;
          if (r1?.passed || r2?.passed) practice.passedAfterPractice.n++;
        }
        mandatoryDone.of++;
        if (as.status === "completed") {
          mandatoryDone.n++;
          if (as.due_at) {
            onTime.of++;
            if (as.completed_at && as.completed_at <= as.due_at) onTime.n++;
          }
        } else if (as.due_at && Date.parse(as.due_at) < nowMs) {
          onTime.of++;
        }
      }
    }
  }

  // Errors revisited by spaced review weeks later: fixed or still there.
  const review = { fixed: 0, persistent: 0, top: [] as Impact["review"]["top"] };
  const byError = new Map<string, { short: string; fixed: number; persistent: number }>();
  const histories = await Promise.all(sectionIds.map((id) => classHistory(db, id, nowMs, lang)));
  for (const h of histories)
    for (const st of h.values())
      for (const e of st.errors) {
        if (e.status === "not_retested") continue;
        review[e.status]++;
        // Same wrong idea across quizzes and classes = one line.
        const k = e.short;
        const row = byError.get(k) ?? { short: e.short, fixed: 0, persistent: 0 };
        row[e.status]++;
        byError.set(k, row);
      }
  review.top = [...byError.values()].sort((a, b) => b.fixed + b.persistent - (a.fixed + a.persistent)).slice(0, 6);

  const live = quizzes.filter((q) => q.expected !== null);
  const answered = { n: live.reduce((x, q) => x + q.participants, 0), of: live.reduce((x, q) => x + (q.expected ?? 0), 0) };
  const total = all.reduce((x, s) => x + sessionCostUsd(s.generation, s.brief), 0);
  const answers = quizzes.reduce((x, q) => x + q.participants, 0);
  return {
    quizzes,
    practice,
    review,
    participation: { answered, mandatoryDone, onTime },
    cost: { total, quizzes: all.length, perQuiz: all.length ? total / all.length : null, perAnswer: answers ? total / answers : null },
  };
}

// ------------------------------------------------------------------ quality audit

export type QuizAudit = {
  session_id: string;
  section_id: string;
  title: string;
  date: string;
  status: string;
  archived: boolean;
  planned: number | null;
  kept: number;
  dropped: number | null;
  rewritten: number | null;
  unverified: number;
  excluded: number;
  unusedOptions: number;
  fallbackCalls: number;
  cost: number;
  items: ItemAudit[];
};
export type SetAudit = {
  set_id: string;
  session_id: string;
  title: string;
  mandatory: boolean;
  flagged: boolean;
  note: string | null;
  students: number;
  r1: Rate;
  signal: "too_easy" | "too_hard" | null;
};

type Gen = { planned_items?: number; dropped_items?: number; rewritten_items?: number; calls?: { model?: string }[] };

export async function qualityAudit(db: Client, sectionIds: string[], lang: string): Promise<{ quizzes: QuizAudit[]; sets: SetAudit[] }> {
  const ids = sectionIds.length ? sectionIds : ["00000000-0000-0000-0000-000000000000"];
  const { data: sessions } = await db
    .from("sessions")
    .select(
      "id, section_id, status, created_at, closed_at, slide_from, slide_to, generation, brief, archive_stats, unit:units(title), items(id, session_id, position, prompt, type, options, correct_option, excluded, exclusion_reason, checker_passed, checker_note, is_spaced_review), exercise_sets(id, mandatory, checker_passed, checker_note, content, assignments(optional, rechecks(round, passed)))",
    )
    .in("section_id", ids)
    .in("status", ["ready", "open", "closed"])
    .order("created_at", { ascending: false });
  const list = sessions ?? [];
  const itemIds = list.filter((s) => s.status === "closed" && !s.archive_stats).flatMap((s) => s.items.map((i) => i.id));
  const { data: responses } = itemIds.length ? await db.from("responses").select("item_id, answer, score").in("item_id", itemIds) : { data: [] };

  const quizzes: QuizAudit[] = list.map((s) => {
    const g = (s.generation ?? {}) as Gen;
    const archive = s.archive_stats as Archive | null;
    const items = [...s.items].sort((a, b) => a.position - b.position);
    return {
      session_id: s.id,
      section_id: s.section_id,
      title: quizTitle(s, lang),
      date: s.closed_at ?? s.created_at,
      status: s.status,
      archived: Boolean(archive),
      planned: g.planned_items ?? null,
      kept: items.filter((i) => !i.is_spaced_review).length,
      dropped: g.dropped_items ?? null,
      rewritten: g.rewritten_items ?? null,
      unverified: items.filter((i) => i.checker_passed === false).length,
      excluded: items.filter((i) => i.excluded).length,
      unusedOptions: 0,
      fallbackCalls: (g.calls ?? []).filter((c) => c.model === MODELS.fallback).length,
      cost: sessionCostUsd(s.generation, s.brief),
      items: s.status === "closed" ? auditItems(items, responses ?? [], archive?.items) : auditItems(items, []),
    };
  }).map((q) => ({ ...q, unusedOptions: q.items.reduce((x, i) => x + i.unusedOptions, 0) }));

  const sets: SetAudit[] = list.flatMap((s) =>
    s.exercise_sets.map((x) => {
      const assigned = x.assignments.filter((a) => (x.mandatory ? !a.optional : true));
      const r1 = assigned.flatMap((a) => a.rechecks.filter((r) => r.round === 1 && r.passed !== null));
      const passed = r1.filter((r) => r.passed).length;
      const content = x.content as { rounds?: { title?: string }[] } | null;
      return {
        set_id: x.id,
        session_id: s.id,
        title: content?.rounds?.[0]?.title ?? "—",
        mandatory: x.mandatory,
        flagged: x.checker_passed === false,
        note: x.checker_note,
        students: assigned.length,
        r1: { n: passed, of: r1.length },
        signal: r1.length >= 4 && passed === r1.length ? "too_easy" : r1.length >= 3 && passed === 0 ? "too_hard" : null,
      };
    }),
  );
  return { quizzes, sets };
}

/** Questions of recent closed quizzes whose answers suggest a wrong key, for the class's « À suivre ». */
export async function suspectKeys(db: Client, sessionIds: string[]) {
  if (!sessionIds.length) return [];
  const { data: items } = await db
    .from("items")
    .select("id, session_id, position, prompt, type, options, correct_option, excluded, exclusion_reason, checker_passed, checker_note")
    .in("session_id", sessionIds)
    .eq("type", "mcq");
  if (!items?.length) return [];
  const { data: responses } = await db.from("responses").select("item_id, answer, score").in("item_id", items.map((i) => i.id));
  return auditItems(items, responses ?? []).filter((i) => i.flags.includes("key"));
}

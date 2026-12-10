import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { buildBank, normalizeMisconceptions, type AnswerStats, type BankError, type BankGroup, type BankItem, type BankSession } from "./bank-core";

/*
 * Loads a unit's question bank (rules in bank-core.ts). Works with the
 * teacher's client (row-level security: their own quizzes) or the admin
 * client in the preparation pipeline (then pass teacherId, so that only this
 * teacher's « Problème » verdicts count).
 */

type Client = SupabaseClient<Database>;

const PAGE = 1000;
const IDS_PER_QUERY = 50;

function chunks<T>(xs: T[], n: number) {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Every row of a query, past PostgREST's page size. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return out;
  }
}

export async function loadBank(db: Client, unitId: string, teacherId?: string): Promise<BankGroup[]> {
  const { data: rows, error } = await db
    .from("sessions")
    .select("id, section_id, status, created_at, slide_from, slide_to, settings, errors, archive_stats")
    .eq("unit_id", unitId)
    .in("status", ["ready", "open", "closed"]);
  if (error) throw new Error(error.message);
  const sessions: BankSession[] = (rows ?? []).map((s) => {
    const settings = (s.settings ?? {}) as { language?: string; teacher_language?: string };
    const archive = s.archive_stats as { items?: Record<string, { answered: number; score_sum: number }> } | null;
    return {
      id: s.id,
      section_id: s.section_id,
      status: s.status,
      created_at: s.created_at,
      slide_from: s.slide_from,
      slide_to: s.slide_to,
      language: settings.language ?? "fr",
      teacher_language: settings.teacher_language ?? "fr",
      errors: Array.isArray(s.errors) ? (s.errors as BankError[]) : [],
      archived: archive ? (archive.items ?? {}) : null,
    };
  });
  if (!sessions.length) return [];

  const items: BankItem[] = [];
  const stats = new Map<string, AnswerStats>();
  const badItems = new Set<string>();
  const resolved = new Set<string>();
  const keyChecked = new Set<string>();
  const wrongFeedback = new Set<string>();
  const closed = sessions.filter((s) => s.status === "closed" && !s.archived).map((s) => s.id);

  for (const ids of chunks(sessions.map((s) => s.id), IDS_PER_QUERY)) {
    const rows = await all((a, b) =>
      db
        .from("items")
        .select("id, session_id, type, prompt, options, correct_option, misconceptions, rubric, explanation, source_slides, is_spaced_review, excluded, checker_passed, bank_hidden")
        .in("session_id", ids)
        .order("id")
        .range(a, b),
    );
    for (const r of rows) {
      items.push({
        ...r,
        options: Array.isArray(r.options) ? (r.options as string[]) : null,
        misconceptions: normalizeMisconceptions(r.misconceptions),
      });
    }
    const flags = await all((a, b) => db.from("flags").select("item_id, resolved_at").eq("kind", "bad_item").in("session_id", ids).order("id").range(a, b));
    for (const f of flags) {
      if (!f.item_id) continue;
      if (f.resolved_at) resolved.add(f.item_id);
      else badItems.add(f.item_id);
    }
    const verdicts = await all((a, b) => {
      const q = db.from("ai_feedback").select("target_id").eq("target_kind", "item").eq("verdict", "wrong").in("session_id", ids);
      return (teacherId ? q.eq("teacher_id", teacherId) : q).order("id").range(a, b);
    });
    for (const v of verdicts) wrongFeedback.add(v.target_id);
  }
  for (const ids of chunks(closed, IDS_PER_QUERY)) {
    const rows = await all((a, b) => db.from("item_answer_stats").select("item_id, answered, score_sum, choices").in("session_id", ids).order("item_id").range(a, b));
    for (const r of rows) {
      if (r.item_id) stats.set(r.item_id, { answered: r.answered ?? 0, score_sum: Number(r.score_sum ?? 0), choices: r.choices ?? null });
    }
  }

  // « Traité » on every doubtful-key flag of a question: its key was checked by the teacher.
  for (const id of resolved) if (!badItems.has(id)) keyChecked.add(id);
  return buildBank({ sessions, items, stats, badItems, wrongFeedback, keyChecked });
}

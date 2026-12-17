import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/** Cost of every brief written for a quiz (older briefs carry only their own cost). */
export function briefCostUsd(brief: Json | null | undefined) {
  const b = (brief ?? {}) as { cost_usd?: number; cost_total_usd?: number };
  return b.cost_total_usd ?? b.cost_usd ?? 0;
}

/** AI cost recorded on a quiz: preparation, edits, grading, practice, briefs. */
export function sessionCostUsd(generation: Json | null, brief?: Json | null) {
  const g = (generation ?? {}) as { cost_usd?: number; edits_cost_usd?: number; finalize?: { cost_usd?: number }; exercises_cost_usd?: number };
  return (g.cost_usd ?? 0) + (g.edits_cost_usd ?? 0) + (g.finalize?.cost_usd ?? 0) + (g.exercises_cost_usd ?? 0) + briefCostUsd(brief);
}

/**
 * This month's AI spending for the signed-in teacher (quizzes created this
 * month, read through RLS, plus what deleted quizzes of this month had cost,
 * kept in ai_spend_carry) against their monthly budget.
 */
export async function monthlyBudget(db: Client, teacherId: string) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const [{ data: sessions }, { data: teacher }, { data: carry }] = await Promise.all([
    db.from("sessions").select("generation, brief").gte("created_at", start.toISOString()),
    db.from("teachers").select("monthly_ai_budget_usd").eq("id", teacherId).maybeSingle(),
    db.from("ai_spend_carry").select("usd").eq("teacher_id", teacherId).eq("month", start.toISOString().slice(0, 10)).maybeSingle(),
  ]);
  const spent = (sessions ?? []).reduce((s, x) => s + sessionCostUsd(x.generation, x.brief), 0) + Number(carry?.usd ?? 0);
  const limit = Number(teacher?.monthly_ai_budget_usd ?? 30);
  return { spent, limit, left: limit - spent, exhausted: spent >= limit };
}

/** Throws when the teacher's monthly AI budget is used up (message in their language). */
export async function assertBudget(db: Client, teacherId: string, message: (limit: string) => string) {
  const b = await monthlyBudget(db, teacherId);
  if (b.exhausted) throw new Error(message(b.limit.toFixed(0)));
}

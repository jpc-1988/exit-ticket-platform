import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/** AI cost recorded on a quiz: preparation, edits, grading, practice. */
export function sessionCostUsd(generation: Json | null) {
  const g = (generation ?? {}) as { cost_usd?: number; edits_cost_usd?: number; finalize?: { cost_usd?: number }; exercises_cost_usd?: number };
  return (g.cost_usd ?? 0) + (g.edits_cost_usd ?? 0) + (g.finalize?.cost_usd ?? 0) + (g.exercises_cost_usd ?? 0);
}

/**
 * This month's AI spending for the signed-in teacher (quizzes created this
 * month, read through RLS) against their monthly budget.
 */
export async function monthlyBudget(db: Client, teacherId: string) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const [{ data: sessions }, { data: teacher }] = await Promise.all([
    db.from("sessions").select("generation").gte("created_at", start.toISOString()),
    db.from("teachers").select("monthly_ai_budget_usd").eq("id", teacherId).maybeSingle(),
  ]);
  const spent = (sessions ?? []).reduce((s, x) => s + sessionCostUsd(x.generation), 0);
  const limit = Number(teacher?.monthly_ai_budget_usd ?? 30);
  return { spent, limit, left: limit - spent, exhausted: spent >= limit };
}

/** Throws when the teacher's monthly AI budget is used up (message in their language). */
export async function assertBudget(db: Client, teacherId: string, message: (limit: string) => string) {
  const b = await monthlyBudget(db, teacherId);
  if (b.exhausted) throw new Error(message(b.limit.toFixed(0)));
}

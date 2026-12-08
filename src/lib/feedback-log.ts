import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json, Tables } from "@/lib/supabase/database.types";
import type { EditKind } from "@/lib/feedback";

type Client = SupabaseClient<Database>;

/** The text a teacher judged, kept with the feedback so it still reads after the item changes. */
export function itemSnapshot(it: Pick<Tables<"items">, "prompt" | "options" | "correct_option" | "type">) {
  const options = it.type === "mcq" ? ((it.options as string[] | null) ?? []) : [];
  const lines = [it.prompt, ...options.map((o, k) => `${k === it.correct_option ? "✓" : "○"} ${o}`)];
  return lines.join("\n").slice(0, 4000);
}

/**
 * Implicit feedback: a teacher changed an AI-written question in the quiz
 * editor before launch. Logged with the question as it was. Never blocks the
 * edit: a failed log is only reported in the server logs.
 */
export async function logItemEdit(
  supabase: Client,
  sessionId: string,
  before: Pick<Tables<"items">, "id" | "prompt" | "options" | "correct_option" | "type" | "teacher_written">,
  kind: EditKind,
  instruction?: string,
) {
  if (before.teacher_written) return;
  const edit: Json = instruction?.trim() ? { kind, instruction: instruction.trim().slice(0, 1000) } : { kind };
  const { error } = await supabase.from("ai_feedback").insert({
    session_id: sessionId,
    target_kind: "item",
    target_id: before.id,
    verdict: "edited",
    edit,
    snapshot: itemSnapshot(before),
  });
  if (error) console.error("ai_feedback edit log:", error.message);
}

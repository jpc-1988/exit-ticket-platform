"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { Brief } from "@/lib/brief";
import { errorIndex } from "@/lib/errors";
import { canRemoveFromScore, normaliseFeedback } from "@/lib/feedback";
import { itemSnapshot } from "@/lib/feedback-log";
import { runPractice } from "@/lib/exercises/publish";
import { finalizeSession } from "@/lib/scoring";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTeacher } from "@/lib/teacher";

export type FeedbackResult = { ok: true } | { ok: false; error: string };

/**
 * Record (or clear, with verdict null) the teacher's verdict on one piece of
 * AI output. The text judged is read here from the database, not from the
 * browser, and kept with the verdict.
 */
export async function saveFeedback(
  sessionId: string,
  kind: string,
  targetId: string,
  verdict: "good" | "wrong" | null,
  reasons: string[] = [],
  comment = "",
): Promise<FeedbackResult> {
  const { supabase, user, t } = await requireTeacher();
  const match = supabase
    .from("ai_feedback")
    .select("id")
    .eq("teacher_id", user.id)
    .eq("session_id", sessionId)
    .eq("target_kind", kind)
    .eq("target_id", targetId)
    .neq("verdict", "edited");

  if (verdict === null) {
    const { data: existing } = await match;
    if (existing?.length) await supabase.from("ai_feedback").delete().in("id", existing.map((r) => r.id));
    revalidatePath(`/enseignant/sessions/${sessionId}`);
    return { ok: true };
  }

  const input = normaliseFeedback(kind, verdict, reasons, comment);
  if (!input) return { ok: false, error: t.feedback.invalid };
  if (input.verdict === "wrong" && !input.reasons.length) return { ok: false, error: t.feedback.pickReason };

  const snapshot = await snapshotOf(supabase, sessionId, input.kind, targetId);
  if (snapshot === null) return { ok: false, error: t.feedback.notFound };

  const row = { verdict: input.verdict, reasons: input.reasons, comment: input.comment, snapshot, updated_at: new Date().toISOString() };
  const { data: existing } = await match.maybeSingle();
  const { error } = existing
    ? await supabase.from("ai_feedback").update(row).eq("id", existing.id)
    : await supabase.from("ai_feedback").insert({ ...row, session_id: sessionId, target_kind: input.kind, target_id: targetId });
  if (error) {
    console.error(error);
    return { ok: false, error: t.common.failed };
  }
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

type Client = Awaited<ReturnType<typeof requireTeacher>>["supabase"];

/** The text the teacher is judging, or null when the target is not in this quiz (or not theirs: RLS). */
async function snapshotOf(supabase: Client, sessionId: string, kind: string, targetId: string): Promise<string | null> {
  if (kind === "item") {
    const { data } = await supabase.from("items").select("prompt, options, correct_option, type").eq("session_id", sessionId).eq("id", targetId).maybeSingle();
    return data ? itemSnapshot(data) : null;
  }
  if (kind === "exercise_set") {
    const { data } = await supabase.from("exercise_sets").select("content, misconceptions").eq("session_id", sessionId).eq("id", targetId).maybeSingle();
    if (!data) return null;
    const title = (data.content as { rounds?: { title?: string }[] } | null)?.rounds?.[0]?.title ?? "";
    return [title, data.misconceptions.join(" ; ")].filter(Boolean).join("\n").slice(0, 4000);
  }
  const { data: session } = await supabase.from("sessions").select("brief, errors, items(objective_key, misconceptions)").eq("id", sessionId).maybeSingle();
  if (!session) return null;
  if (kind === "brief") {
    const brief = session.brief as Brief | null;
    if (!brief) return null;
    const [writtenAt, point] = [targetId.slice(0, targetId.lastIndexOf(":")), targetId.slice(targetId.lastIndexOf(":") + 1)];
    if (writtenAt !== brief.written_at) return null;
    if (point === "acquis") return brief.acquis.slice(0, 4000);
    const r = brief.reprendre[Number(point)];
    return r ? `${r.point}\n${r.why}\n${r.activity}`.slice(0, 4000) : null;
  }
  if (kind === "error_label") {
    const idx = errorIndex(session.errors, session.items);
    return idx.catalogue.some((e) => e.key === targetId) ? idx.label(targetId).slice(0, 4000) : null;
  }
  return null;
}

/**
 * « Retirer du score » / « Remettre dans le score »: the teacher takes a
 * question of a closed quiz out of the score (or puts back one they took out),
 * then scoring and levels run again; practice follows. Item-analysis
 * exclusions are not undone here.
 */
export async function setRemovedFromScore(sessionId: string, itemId: string, remove: boolean): Promise<FeedbackResult> {
  const { supabase, t } = await requireTeacher();
  const { data: session } = await supabase.from("sessions").select("id, status, archive_stats, items(id, excluded, is_spaced_review, teacher_excluded)").eq("id", sessionId).maybeSingle();
  if (!session) return { ok: false, error: t.common.quizNotFound };
  if (session.status !== "closed" || session.archive_stats) return { ok: false, error: t.session.notClosed };
  const item = session.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: t.feedback.notFound };
  if (remove && !canRemoveFromScore(session.items, itemId)) return { ok: false, error: t.feedback.cannotRemove };
  if (!remove && !item.teacher_excluded) return { ok: true };

  const { error } = await supabase
    .from("items")
    .update(remove ? { excluded: true, teacher_excluded: true, exclusion_reason: t.feedback.removedReason } : { excluded: false, teacher_excluded: false, exclusion_reason: null })
    .eq("id", itemId)
    .eq("session_id", sessionId);
  if (error) return { ok: false, error: error.message };
  try {
    await finalizeSession(createAdminClient(), sessionId);
    // Levels may have changed: practice is brought back in line and the brief rewritten.
    await supabase.from("sessions").update({ error: null, exercises_status: "pending", exercises_error: null, brief_stage: null }).eq("id", sessionId);
    after(() => runPractice(createAdminClient(), sessionId).catch((e) => console.error("[practice]", e)));
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : t.session.gradingFailedShort };
  }
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

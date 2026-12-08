"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { Json } from "@/lib/supabase/database.types";
import { accommodationsFor, deadlineFor, GRACE_SECONDS, requireStudent } from "@/lib/student";

export type JoinState = { error?: string };

export async function joinQuiz(_: JoinState, formData: FormData): Promise<JoinState> {
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  const { student, admin, t } = await requireStudent();
  if (code.length !== 6) return { error: t.codeSixDigits };

  const { data: session } = await admin
    .from("sessions")
    .select("id, section_id")
    .eq("join_code", code)
    .eq("status", "open")
    .maybeSingle();
  if (!session || session.section_id !== student.section_id) {
    return { error: t.noOpenQuiz };
  }
  redirect(`/eleve/quiz/${session.id}`);
}

const answerSchema = z.union([
  z.object({ choice: z.number().int().min(0).max(9) }),
  z.object({ text: z.string().max(2000) }),
]);

export type SaveResult = { ok: true } | { ok: false; error: string; closed?: boolean };

/** Autosave one answer. MCQ answers are scored here, deterministically. */
export async function saveAnswer(sessionId: string, itemId: string, answer: unknown): Promise<SaveResult> {
  const { student, admin, t } = await requireStudent();
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success) return { ok: false, error: t.invalidAnswer };

  const check = await canAnswer(admin, t, sessionId, student.id, student.section_id);
  if (!check.ok) return check;

  const { data: item } = await admin
    .from("items")
    .select("id, type, correct_option, options")
    .eq("id", itemId)
    .eq("session_id", sessionId)
    .maybeSingle();
  if (!item) return { ok: false, error: t.questionNotFound };

  let score: number | null = null;
  if (item.type === "mcq") {
    if (!("choice" in parsed.data)) return { ok: false, error: t.invalidAnswer };
    const n = ((item.options as string[] | null) ?? []).length;
    if (parsed.data.choice >= n) return { ok: false, error: t.invalidAnswer };
    score = parsed.data.choice === item.correct_option ? 1 : 0;
  } else if (!("text" in parsed.data)) {
    return { ok: false, error: t.invalidAnswer };
  }

  const { error } = await admin.from("responses").upsert(
    {
      item_id: itemId,
      student_id: student.id,
      answer: parsed.data as NonNullable<Json>,
      score,
      graded_by: item.type === "mcq" ? "code" : null,
    },
    { onConflict: "item_id,student_id" },
  );
  if (error) return { ok: false, error: t.saveFailed };
  return { ok: true };
}

export async function submitQuiz(sessionId: string): Promise<SaveResult> {
  const { student, admin, t } = await requireStudent();
  const { data: session } = await admin
    .from("sessions")
    .select("section_id")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session || session.section_id !== student.section_id) return { ok: false, error: t.quizNotFound };
  // Submitting after the deadline or after closing is fine: it only records the time.
  await admin
    .from("submissions")
    .update({ submitted_at: new Date().toISOString() })
    .eq("session_id", sessionId)
    .eq("student_id", student.id)
    .is("submitted_at", null);
  return { ok: true };
}

type Admin = Awaited<ReturnType<typeof requireStudent>>["admin"];
type T = Awaited<ReturnType<typeof requireStudent>>["t"];

async function canAnswer(admin: Admin, t: T, sessionId: string, studentId: string, sectionId: string): Promise<SaveResult> {
  const { data: session } = await admin
    .from("sessions")
    .select("status, section_id, duration_seconds")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session || session.section_id !== sectionId) return { ok: false, error: t.quizNotFound };
  if (session.status !== "open") return { ok: false, error: t.quizOver, closed: true };

  const { data: sub } = await admin
    .from("submissions")
    .select("started_at, submitted_at")
    .eq("session_id", sessionId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!sub) return { ok: false, error: t.notStarted };
  if (sub.submitted_at) return { ok: false, error: t.alreadySubmitted, closed: true };
  const { extraTimePct } = await accommodationsFor(admin, studentId);
  const limit = deadlineFor(sub.started_at, session.duration_seconds, extraTimePct).getTime() + GRACE_SECONDS * 1000;
  if (Date.now() > limit) return { ok: false, error: t.timeUp, closed: true };
  return { ok: true };
}

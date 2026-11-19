"use server";

import { after } from "next/server";
import { z } from "zod";
import { summarizeFollowUp } from "@/lib/follow-up";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ExerciseContent } from "@/lib/ai/exercises";
import type { Json } from "@/lib/supabase/database.types";
import { requireStudent } from "@/lib/student";

/** A student passes a re-check with at least 2 of 3 right. */
const RECHECK_PASS = 2;

async function ownAssignment(assignmentId: string) {
  const ctx = await requireStudent();
  const { data: a } = await ctx.admin
    .from("assignments")
    .select("id, student_id, status, round, optional, answers, started_at, release_at, set:exercise_sets(id, mandatory, content, session_id, session:sessions(section:sections(course:courses(teacher_id))))")
    .eq("id", assignmentId)
    .maybeSingle();
  if (!a || a.student_id !== ctx.student.id || new Date(a.release_at) > new Date()) throw new Error(ctx.t.quizNotFound);
  return { ...ctx, a };
}

/** Save step answers as the student goes (practice is not graded). */
export async function saveProgress(assignmentId: string, round: number, answers: unknown): Promise<{ ok: boolean }> {
  try {
    const { admin, a } = await ownAssignment(assignmentId);
    if (a.status === "completed") return { ok: true };
    const all = (a.answers ?? {}) as Record<string, unknown>;
    await admin
      .from("assignments")
      .update({
        answers: { ...all, [`round${round}`]: answers } as Json,
        status: "in_progress",
        started_at: a.started_at ?? new Date().toISOString(),
      })
      .eq("id", assignmentId);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** Optional practice has no re-check: finishing completes it. */
export async function finishOptional(assignmentId: string): Promise<{ ok: boolean }> {
  try {
    const { admin, a } = await ownAssignment(assignmentId);
    if (a.set?.mandatory && !a.optional) return { ok: false };
    await admin.from("assignments").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", assignmentId);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export type RecheckResult =
  | { ok: true; outcome: "passed" | "next_round" | "failed"; correct: number; review: { correct_option: number; explanation: string }[] }
  | { ok: false; error: string };

/**
 * Score the 3-question re-check in code. Pass → done. Fail on round 1 →
 * round 2 (already written). Fail on round 2 → done, and the teacher is
 * flagged.
 */
export async function submitRecheck(assignmentId: string, choices: number[]): Promise<RecheckResult> {
  const parsed = z.array(z.number().int().min(0).max(3)).length(3).safeParse(choices);
  try {
    const { admin, a, t, student } = await ownAssignment(assignmentId);
    if (!parsed.success) return { ok: false, error: t.answerAllRecheck };
    if (!a.set?.mandatory || a.optional || a.status === "completed") return { ok: false, error: t.quizOver };

    const content = a.set.content as ExerciseContent;
    const round = content.rounds[a.round - 1];
    const recheck = round?.recheck ?? [];
    if (recheck.length < 3) return { ok: false, error: t.quizNotFound };
    const correct = recheck.reduce((n, q, i) => n + (parsed.data[i] === q.correct_option ? 1 : 0), 0);
    const passed = correct >= RECHECK_PASS;

    await admin.from("rechecks").upsert(
      {
        assignment_id: a.id,
        student_id: student.id,
        round: a.round,
        items: recheck as Json,
        answers: parsed.data as Json,
        score_pct: Math.round((correct / recheck.length) * 10000) / 100,
        passed,
      },
      { onConflict: "assignment_id,round" },
    );

    let outcome: "passed" | "next_round" | "failed";
    if (passed) {
      outcome = "passed";
      await admin.from("assignments").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", a.id);
    } else if (a.round === 1 && content.rounds.length > 1) {
      outcome = "next_round";
      await admin.from("assignments").update({ round: 2 }).eq("id", a.id);
    } else {
      outcome = "failed";
      await admin.from("assignments").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", a.id);
      const teacherId = a.set.session?.section?.course?.teacher_id;
      if (teacherId) {
        const { data: flag } = await admin
          .from("flags")
          .insert({
            teacher_id: teacherId,
            kind: "recheck_failed",
            student_id: student.id,
            session_id: a.set.session_id,
            assignment_id: a.id,
            note: "Deux vérifications échouées après l'exercice obligatoire.",
          })
          .select("id")
          .single();
        // Teacher-facing summary, written after the response is sent: the student never waits for it or sees it.
        if (flag) after(() => summarizeFollowUp(createAdminClient(), flag.id).catch((e) => console.error(e)));
      }
    }
    return { ok: true, outcome, correct, review: recheck.map((q) => ({ correct_option: q.correct_option, explanation: q.explanation })) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Erreur." };
  }
}

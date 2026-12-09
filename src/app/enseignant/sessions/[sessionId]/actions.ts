"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { prepProgress, resumePrep, runPreparation, type PrepProgress, type PrepState } from "@/lib/ai/prepare";
import { writeBrief } from "@/lib/brief";
import type { Json } from "@/lib/supabase/database.types";
import { runPractice } from "@/lib/exercises/publish";
import { finalizeSession } from "@/lib/scoring";
import { isGrade, teacherGrade } from "@/lib/grading-check";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTeacher } from "@/lib/teacher";

async function ownedSession(sessionId: string) {
  const { supabase, t, lang } = await requireTeacher();
  const { data } = await supabase
    .from("sessions")
    .select("id, status, section_id, unit_id, slide_to")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data) throw new Error(t.common.quizNotFound);
  return { supabase, session: data, t, lang };
}

export async function openSession(sessionId: string) {
  const { supabase, session } = await ownedSession(sessionId);
  if (session.status !== "ready") return;
  await supabase.from("sessions").update({ status: "open", opened_at: new Date().toISOString() }).eq("id", sessionId);
  // The class has now covered these slides: next quiz starts after them.
  await supabase
    .from("sections")
    .update({ current_unit_id: session.unit_id, last_slide_covered: session.slide_to })
    .eq("id", session.section_id);
  revalidatePath(`/enseignant/sessions/${sessionId}`);
}

export type CloseResult = { ok: true } | { ok: false; error: string };

export async function closeSession(sessionId: string, dueAt: string | null): Promise<CloseResult> {
  const { supabase, session, t, lang } = await ownedSession(sessionId);
  if (session.status !== "open") return { ok: true };
  const due = dueAt && !Number.isNaN(Date.parse(dueAt)) ? new Date(dueAt).toISOString() : null;
  await supabase
    .from("sessions")
    .update({ status: "closed", closed_at: new Date().toISOString(), due_at: due, exercises_status: "pending" })
    .eq("id", sessionId);
  try {
    // Ownership checked above; scoring writes grades the teacher cannot write directly.
    await finalizeSession(createAdminClient(), sessionId);
  } catch (e) {
    console.error(e);
    await supabase.from("sessions").update({ error: e instanceof Error ? e.message : t.session.gradingFailedShort }).eq("id", sessionId);
    revalidatePath(`/enseignant/sessions/${sessionId}`);
    return { ok: false, error: t.session.gradingFailed };
  }
  await supabase.from("sessions").update({ error: null }).eq("id", sessionId);
  // Practice and the brief for the next class are written after the response, on the server:
  // they do not depend on the teacher keeping this page open.
  after(() => runPractice(createAdminClient(), sessionId).catch((e) => console.error("[practice]", e)));
  after(() => writeBrief(createAdminClient(), sessionId, "quiz", { teacherLanguage: lang }).catch((e) => console.error(e)));
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

export type PublishResult = { ok: true; generated: number; remaining: number; failed: string[]; busy: boolean } | { ok: false; error: string };

/**
 * Generate and publish practice for a closed quiz, one batch of sets per call.
 * The quiz page calls again while `remaining` > 0 and progress is made, and
 * waits while another run (the one started at close) holds the claim.
 */
export async function publishExercises(sessionId: string): Promise<PublishResult> {
  const { supabase, session, t } = await ownedSession(sessionId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  try {
    const res = await runPractice(createAdminClient(), sessionId, { oneBatch: true });
    if (!res.busy) revalidatePath(`/enseignant/sessions/${sessionId}`);
    if (res.failed.length && !res.generated && !res.remaining) return { ok: false, error: res.failed.join("\n") };
    return { ok: true, ...res };
  } catch (e) {
    console.error(e);
    await supabase.from("sessions").update({ exercises_status: "failed", exercises_error: e instanceof Error ? e.message : t.common.failed }).eq("id", sessionId);
    return { ok: false, error: e instanceof Error ? e.message : t.session.exercisesFailed };
  }
}

/** Move a student to another level for this quiz; practice follows. */
export async function setTier(
  sessionId: string,
  studentId: string,
  tier: "passed" | "fragile" | "not_understood",
): Promise<PublishResult> {
  const { supabase, session, t } = await ownedSession(sessionId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  const { data: row } = await supabase
    .from("quiz_results")
    .select("tier")
    .eq("session_id", sessionId)
    .eq("student_id", studentId)
    .maybeSingle();
  if (!row) return { ok: false, error: t.session.resultNotFound };
  await supabase
    .from("quiz_results")
    .update({ tier_override: tier === row.tier ? null : tier })
    .eq("session_id", sessionId)
    .eq("student_id", studentId);
  // If a run is writing practice right now, the quiz page waits for it and syncs again.
  await supabase.from("sessions").update({ exercises_status: "pending", exercises_error: null }).eq("id", sessionId);
  return publishExercises(sessionId);
}

export async function rerunScoring(sessionId: string): Promise<CloseResult> {
  // Note: re-running recomputes tiers; teacher overrides are kept (tier_override).
  const { supabase, session, t } = await ownedSession(sessionId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  try {
    await finalizeSession(createAdminClient(), sessionId);
    // Levels may have changed: practice is brought back in line.
    await supabase.from("sessions").update({ error: null, exercises_status: "pending", exercises_error: null, brief_stage: null }).eq("id", sessionId);
    after(() => runPractice(createAdminClient(), sessionId).catch((e) => console.error("[practice]", e)));
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : t.session.gradingFailedShort };
  }
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

export async function toggleAbsent(sessionId: string, studentId: string, absent: boolean) {
  const { supabase } = await ownedSession(sessionId);
  if (absent) {
    await supabase.from("session_absences").upsert({ session_id: sessionId, student_id: studentId });
  } else {
    await supabase.from("session_absences").delete().eq("session_id", sessionId).eq("student_id", studentId);
  }
  revalidatePath(`/enseignant/sessions/${sessionId}`);
}

export type LiveStatus = {
  status: string;
  /** Student sign-in paused for this class (too many wrong codes): shown with « Débloquer » during the quiz. */
  loginBlocked: boolean;
  students: { id: string; name: string; state: "absent" | "waiting" | "in_progress" | "submitted"; answered: number }[];
  items: { id: string; position: number; type: string; answered: number; correct: number | null }[];
};

/** Polled every few seconds by the teacher's live view. Teacher-only (RLS). */
export async function getLiveStatus(sessionId: string): Promise<LiveStatus> {
  const { supabase, session } = await ownedSession(sessionId);
  const [{ data: students }, { data: subs }, { data: absences }, { data: items }, { data: section }] = await Promise.all([
    supabase.from("students").select("id, first_name, last_initial").eq("section_id", session.section_id).eq("active", true),
    supabase.from("submissions").select("student_id, submitted_at").eq("session_id", sessionId),
    supabase.from("session_absences").select("student_id").eq("session_id", sessionId),
    supabase.from("items").select("id, position, type").eq("session_id", sessionId).order("position"),
    supabase.from("sections").select("class_code").eq("id", session.section_id).maybeSingle(),
  ]);
  // Only while students can still join: the check is a service-role RPC (the limits table is private).
  const { data: blocked } =
    section && (session.status === "ready" || session.status === "open")
      ? await createAdminClient().rpc("student_login_blocked", { p_class_code: section.class_code })
      : { data: false };
  const { data: responses } = await supabase
    .from("responses")
    .select("item_id, student_id, score")
    .in("item_id", (items ?? []).map((i) => i.id));

  const absent = new Set((absences ?? []).map((a) => a.student_id));
  return {
    status: session.status,
    loginBlocked: Boolean(blocked),
    students: (students ?? [])
      .map((s) => {
        const sub = subs?.find((x) => x.student_id === s.id);
        const state: LiveStatus["students"][number]["state"] = sub?.submitted_at
          ? "submitted"
          : sub
            ? "in_progress"
            : absent.has(s.id)
              ? "absent"
              : "waiting";
        return {
          id: s.id,
          name: `${s.first_name}${s.last_initial ? ` ${s.last_initial}.` : ""}`,
          state,
          answered: (responses ?? []).filter((r) => r.student_id === s.id).length,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    items: (items ?? []).map((i) => {
      const rs = (responses ?? []).filter((r) => r.item_id === i.id);
      return {
        id: i.id,
        position: i.position,
        type: i.type,
        answered: rs.length,
        correct: i.type === "mcq" ? rs.filter((r) => Number(r.score) === 1).length : null,
      };
    }),
  };
}

/** « Débloquer la connexion » from the live quiz page, where the teacher is when students cannot sign in. */
export async function unblockLoginFromQuiz(sessionId: string) {
  const { supabase, session } = await ownedSession(sessionId);
  const { data: section } = await supabase.from("sections").select("class_code").eq("id", session.section_id).maybeSingle();
  if (!section) return;
  const { error } = await createAdminClient().rpc("student_login_unblock", { p_class_code: section.class_code });
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------- reuse in another class

export type DuplicateResult = { ok: true; sessionId: string } | { ok: false; error: string };

/**
 * Copy a quiz (objectives, items, answer keys, settings) to another class of
 * the same level, ready to launch with its own join code. No AI call.
 */
export async function duplicateSession(sessionId: string, targetSectionId: string): Promise<DuplicateResult> {
  const { supabase, t } = await requireTeacher();
  const { data: source } = await supabase
    .from("sessions")
    .select("*, section:sections(course_id), items(*)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!source || !source.items.length) return { ok: false, error: t.common.quizNotFound };
  const { data: target } = await supabase.from("sections").select("id, course_id").eq("id", targetSectionId).maybeSingle();
  if (!target || target.course_id !== source.section?.course_id) return { ok: false, error: t.duplicate.targetNotFound };

  const { randomInt } = await import("node:crypto");
  let created: { id: string } | null = null;
  for (let attempt = 0; attempt < 6 && !created; attempt++) {
    const { data, error } = await supabase
      .from("sessions")
      .insert({
        section_id: target.id,
        unit_id: source.unit_id,
        slide_from: source.slide_from,
        slide_to: source.slide_to,
        voice_note: source.voice_note,
        duration_seconds: source.duration_seconds,
        objectives: source.objectives,
        errors: source.errors,
        settings: source.settings,
        generation: { duplicated_from: source.id } as NonNullable<Json>,
        status: "ready",
        join_code: String(randomInt(100000, 1000000)),
      })
      .select("id")
      .single();
    if (data) created = data;
    else if (error?.code !== "23505") return { ok: false, error: error?.message ?? t.duplicate.failed };
  }
  if (!created) return { ok: false, error: t.duplicate.failed };

  const { error: itemsError } = await supabase.from("items").insert(
    source.items
      // Review items target this class's own earlier errors: not copied.
      .filter((it) => !it.excluded && !it.review_of)
      .sort((a, b) => a.position - b.position)
      .map((it, i) => ({
        session_id: created!.id,
        position: i + 1,
        objective_key: it.objective_key,
        type: it.type,
        prompt: it.prompt,
        options: it.options,
        correct_option: it.correct_option,
        rubric: it.rubric,
        misconceptions: it.misconceptions,
        source_slides: it.source_slides,
        is_spaced_review: it.is_spaced_review,
        explanation: it.explanation,
        checker_passed: it.checker_passed,
        checker_note: it.checker_note,
      })),
  );
  if (itemsError) {
    await supabase.from("sessions").delete().eq("id", created.id);
    return { ok: false, error: itemsError.message };
  }
  revalidatePath(`/enseignant/classes/${target.id}`);
  return { ok: true, sessionId: created.id };
}

// ---------------------------------------------------------------- preparation

/**
 * Advance the quiz preparation (one request's worth of steps) and return
 * where it stands. When another request holds it, only the progress.
 */
export async function advancePreparation(sessionId: string): Promise<PrepProgress> {
  await ownedSession(sessionId);
  const admin = createAdminClient();
  await runPreparation(admin, sessionId);
  return preparationProgress(sessionId);
}

export async function preparationProgress(sessionId: string): Promise<PrepProgress> {
  const { supabase, lang } = await ownedSession(sessionId);
  const { data } = await supabase.from("sessions").select("status, error, generation").eq("id", sessionId).single();
  return prepProgress(data?.status ?? "failed", data?.error ?? null, data?.generation ?? null, lang);
}

/** After a failed preparation: start again from the step that failed. */
export async function restartPreparation(sessionId: string) {
  const { supabase, session } = await ownedSession(sessionId);
  if (session.status !== "failed") return;
  const { data } = await supabase.from("sessions").select("generation").eq("id", sessionId).single();
  const prep = (data?.generation as { prep?: PrepState } | null)?.prep;
  if (!prep) return;
  await supabase
    .from("sessions")
    .update({ status: "generating", error: null, prep_claimed_at: null, generation: { prep: resumePrep(prep) } as unknown as NonNullable<Json> })
    .eq("id", sessionId);
  revalidatePath(`/enseignant/sessions/${sessionId}`);
}

export type GradeResult = { ok: true } | { ok: false; error: string };

/**
 * The teacher confirms or changes the score the model gave one short answer of
 * a closed quiz. Levels are not recomputed here: the results page offers
 * « Recalculer » once the teacher has checked what they wanted.
 */
export async function setShortAnswerGrade(sessionId: string, itemId: string, studentId: string, grade: number): Promise<GradeResult> {
  const { supabase, t } = await requireTeacher();
  if (!isGrade(grade)) return { ok: false, error: t.common.quizNotFound };
  // Ownership through RLS: the teacher's client sees only their own quizzes.
  const { data: session } = await supabase
    .from("sessions")
    .select("id, status, archive_stats, items(id, type)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) return { ok: false, error: t.common.quizNotFound };
  if (session.status !== "closed" || session.archive_stats) return { ok: false, error: t.session.notClosed };
  if (!session.items.some((i) => i.id === itemId && i.type === "short")) return { ok: false, error: t.common.quizNotFound };

  const admin = createAdminClient();
  const { data: current } = await admin
    .from("responses")
    .select("score, graded_by, model_score, error_key")
    .eq("item_id", itemId)
    .eq("student_id", studentId)
    .maybeSingle();
  // graded_by null on a closed quiz: the grader returned nothing for it, the teacher grades it.
  if (!current || (current.graded_by !== "model" && current.graded_by !== "teacher" && current.graded_by !== null)) return { ok: false, error: t.results.notGradedYet };

  const { error } = await admin.from("responses").update(teacherGrade(current, grade)).eq("item_id", itemId).eq("student_id", studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

// ---------------------------------------------------------------- « Relire avant envoi »

export type PracticeReviewResult = { ok: true } | { ok: false; error: string };

/** A practice set of a quiz the teacher owns (RLS), read for a review action. */
async function ownedSet(sessionId: string, setId: string) {
  const { supabase, session, t } = await ownedSession(sessionId);
  const { data: set } = await supabase
    .from("exercise_sets")
    .select("id, held, withheld, content")
    .eq("id", setId)
    .eq("session_id", sessionId)
    .maybeSingle();
  return { supabase, session, t, set };
}

/** Send held practice to the students: one set, or every held set of the quiz. */
export async function sendPractice(sessionId: string, setId: string | null): Promise<PracticeReviewResult> {
  const { supabase, session, t } = await ownedSession(sessionId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  const { data: sets } = await supabase.from("exercise_sets").select("id").eq("session_id", sessionId).eq("held", true);
  const ids = (sets ?? []).map((s) => s.id).filter((id) => setId === null || id === setId);
  if (!ids.length) return { ok: true };
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await admin.from("assignments").update({ release_at: now }).in("exercise_set_id", ids).gt("release_at", now);
  if (error) return { ok: false, error: error.message };
  await admin.from("exercise_sets").update({ held: false }).in("id", ids);
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

/** Do not send a held set: its unreleased assignments go, and it is never re-assigned. */
export async function withholdPractice(sessionId: string, setId: string): Promise<PracticeReviewResult> {
  const { supabase, session, t, set } = await ownedSet(sessionId, setId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  if (!set || !set.held) return { ok: false, error: t.exercises.notHeld };
  const admin = createAdminClient();
  await admin.from("assignments").delete().eq("exercise_set_id", setId).gt("release_at", new Date().toISOString());
  await admin.from("exercise_sets").update({ held: false, withheld: true }).eq("id", setId);
  await logSetEdit(supabase, sessionId, setId, set.content, "deleted");
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

/**
 * Have a held or withheld set written again: it is deleted (its assignments
 * were never released) and the next publishing pass writes a new one for the
 * same group, held again for review.
 */
export async function regeneratePractice(sessionId: string, setId: string): Promise<PracticeReviewResult> {
  const { supabase, session, t, set } = await ownedSet(sessionId, setId);
  if (session.status !== "closed") return { ok: false, error: t.session.notClosed };
  if (!set || (!set.held && !set.withheld)) return { ok: false, error: t.exercises.notHeld };
  const admin = createAdminClient();
  const { data: released } = await admin
    .from("assignments")
    .select("id")
    .eq("exercise_set_id", setId)
    .lte("release_at", new Date().toISOString())
    .limit(1);
  if (released?.length) return { ok: false, error: t.exercises.notHeld };
  await logSetEdit(supabase, sessionId, setId, set.content, "regenerated");
  const { error } = await admin.from("exercise_sets").delete().eq("id", setId);
  if (error) return { ok: false, error: error.message };
  await supabase.from("sessions").update({ exercises_status: "pending", exercises_error: null }).eq("id", sessionId);
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

/** The teacher's choice on a set is implicit feedback on the AI's output (`ai_feedback`, verdict "edited"). */
async function logSetEdit(supabase: Awaited<ReturnType<typeof requireTeacher>>["supabase"], sessionId: string, setId: string, content: Json, kind: "deleted" | "regenerated") {
  const title = ((content as { rounds?: { title?: string }[] } | null)?.rounds?.[0]?.title ?? "").slice(0, 4000);
  const { error } = await supabase.from("ai_feedback").insert({
    session_id: sessionId,
    target_kind: "exercise_set",
    target_id: setId,
    verdict: "edited",
    edit: { kind },
    snapshot: title,
  });
  if (error) console.error("ai_feedback edit log:", error.message);
}

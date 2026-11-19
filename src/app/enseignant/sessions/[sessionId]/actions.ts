"use server";

import { revalidatePath } from "next/cache";
import type { Json } from "@/lib/supabase/database.types";
import { finalizeSession } from "@/lib/scoring";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTeacher } from "@/lib/teacher";

async function ownedSession(sessionId: string) {
  const { supabase } = await requireTeacher();
  const { data } = await supabase
    .from("sessions")
    .select("id, status, section_id, unit_id, slide_to")
    .eq("id", sessionId)
    .maybeSingle();
  if (!data) throw new Error("Quiz introuvable.");
  return { supabase, session: data };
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

export async function closeSession(sessionId: string): Promise<CloseResult> {
  const { supabase, session } = await ownedSession(sessionId);
  if (session.status !== "open") return { ok: true };
  await supabase.from("sessions").update({ status: "closed", closed_at: new Date().toISOString() }).eq("id", sessionId);
  try {
    // Ownership checked above; scoring writes grades the teacher cannot write directly.
    await finalizeSession(createAdminClient(), sessionId);
  } catch (e) {
    console.error(e);
    await supabase.from("sessions").update({ error: e instanceof Error ? e.message : "Correction impossible." }).eq("id", sessionId);
    revalidatePath(`/enseignant/sessions/${sessionId}`);
    return { ok: false, error: "Le quiz est clos, mais la correction a échoué. Utilisez « Relancer la correction »." };
  }
  await supabase.from("sessions").update({ error: null }).eq("id", sessionId);
  revalidatePath(`/enseignant/sessions/${sessionId}`);
  return { ok: true };
}

export async function rerunScoring(sessionId: string): Promise<CloseResult> {
  const { supabase, session } = await ownedSession(sessionId);
  if (session.status !== "closed") return { ok: false, error: "Le quiz n'est pas clos." };
  try {
    await finalizeSession(createAdminClient(), sessionId);
    await supabase.from("sessions").update({ error: null }).eq("id", sessionId);
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Correction impossible." };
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
  students: { id: string; name: string; state: "absent" | "waiting" | "in_progress" | "submitted"; answered: number }[];
  items: { id: string; position: number; type: string; answered: number; correct: number | null }[];
};

/** Polled every few seconds by the teacher's live view. Teacher-only (RLS). */
export async function getLiveStatus(sessionId: string): Promise<LiveStatus> {
  const { supabase, session } = await ownedSession(sessionId);
  const [{ data: students }, { data: subs }, { data: absences }, { data: items }] = await Promise.all([
    supabase.from("students").select("id, first_name, last_initial").eq("section_id", session.section_id).eq("active", true),
    supabase.from("submissions").select("student_id, submitted_at").eq("session_id", sessionId),
    supabase.from("session_absences").select("student_id").eq("session_id", sessionId),
    supabase.from("items").select("id, position, type").eq("session_id", sessionId).order("position"),
  ]);
  const { data: responses } = await supabase
    .from("responses")
    .select("item_id, student_id, score")
    .in("item_id", (items ?? []).map((i) => i.id));

  const absent = new Set((absences ?? []).map((a) => a.student_id));
  return {
    status: session.status,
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

// ---------------------------------------------------------------- reuse in another class

export type DuplicateResult = { ok: true; sessionId: string } | { ok: false; error: string };

/**
 * Copy a quiz (objectives, items, answer keys, settings) to another class of
 * the same level, ready to launch with its own join code. No AI call.
 */
export async function duplicateSession(sessionId: string, targetSectionId: string): Promise<DuplicateResult> {
  const { supabase } = await requireTeacher();
  const { data: source } = await supabase
    .from("sessions")
    .select("*, section:sections(course_id), items(*)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!source || !source.items.length) return { ok: false, error: "Quiz introuvable." };
  const { data: target } = await supabase.from("sections").select("id, course_id").eq("id", targetSectionId).maybeSingle();
  if (!target || target.course_id !== source.section?.course_id) return { ok: false, error: "Classe cible introuvable dans ce niveau." };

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
        settings: source.settings,
        generation: { duplicated_from: source.id } as Json,
        status: "ready",
        join_code: String(randomInt(100000, 1000000)),
      })
      .select("id")
      .single();
    if (data) created = data;
    else if (error?.code !== "23505") return { ok: false, error: error?.message ?? "Copie impossible." };
  }
  if (!created) return { ok: false, error: "Copie impossible." };

  const { error: itemsError } = await supabase.from("items").insert(
    source.items
      .filter((it) => !it.excluded)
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

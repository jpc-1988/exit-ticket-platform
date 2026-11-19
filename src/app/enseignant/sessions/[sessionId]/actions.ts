"use server";

import { revalidatePath } from "next/cache";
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

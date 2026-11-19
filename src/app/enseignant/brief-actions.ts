"use server";

import { revalidatePath } from "next/cache";
import { briefDue, writeBrief } from "@/lib/brief";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTeacher } from "@/lib/teacher";

/** Rewrite a quiz's brief now (teacher-owned quiz). */
export async function rewriteBrief(sessionId: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase } = await requireTeacher();
  const { data: s } = await supabase.from("sessions").select("id, status, due_at, section_id").eq("id", sessionId).maybeSingle();
  if (!s || s.status !== "closed") return { ok: false, error: "Quiz introuvable ou pas encore clos." };
  const stage = briefDue({ ...s, brief_stage: null, brief_claimed_at: null }, Date.now()) ?? "quiz";
  try {
    await writeBrief(createAdminClient(), s.id, stage, { force: true });
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : "Échec." };
  }
  revalidatePath(`/enseignant/sessions/${s.id}`);
  revalidatePath(`/enseignant/classes/${s.section_id}`);
  return { ok: true };
}

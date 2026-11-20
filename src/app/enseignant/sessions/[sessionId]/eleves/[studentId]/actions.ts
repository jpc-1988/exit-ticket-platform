"use server";

import { revalidatePath } from "next/cache";
import { summarizeFollowUp } from "@/lib/follow-up";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireTeacher } from "@/lib/teacher";

/** (Re)write the summary of a follow-up the teacher owns. */
export async function writeSummary(flagId: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase, t, lang } = await requireTeacher();
  // RLS: only the teacher's own flags are visible.
  const { data: flag } = await supabase.from("flags").select("id, session_id, student_id").eq("id", flagId).maybeSingle();
  if (!flag) return { ok: false, error: t.followUp.notFound };
  try {
    await summarizeFollowUp(createAdminClient(), flag.id, lang);
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : t.followUp.summaryFailed };
  }
  revalidatePath(`/enseignant/sessions/${flag.session_id}/eleves/${flag.student_id}`);
  return { ok: true };
}

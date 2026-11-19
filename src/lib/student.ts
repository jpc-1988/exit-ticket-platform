import "server-only";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { studentDict } from "@/lib/i18n/student";
import { createClient } from "@/lib/supabase/server";

/**
 * Signed-in student + a privileged client. Students have almost no direct
 * table access (answer keys must never reach them), so student pages and
 * actions read through the admin client, always scoped to this student.
 */
export async function requireStudent() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role !== "student") redirect("/eleve/connexion");

  const admin = createAdminClient();
  const { data: student } = await admin
    .from("students")
    .select("id, section_id, first_name, active, section:sections(language)")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!student || !student.active) redirect("/eleve/connexion");
  const lang = student.section?.language ?? "fr";
  return { student, admin, lang, t: studentDict(lang) };
}

/** Grace period after a student's personal deadline, for slow networks. */
export const GRACE_SECONDS = 30;

export function deadlineFor(startedAt: string, durationSeconds: number) {
  return new Date(new Date(startedAt).getTime() + durationSeconds * 1000);
}

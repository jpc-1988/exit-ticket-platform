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
    .select("id, section_id, first_name, active, section:sections(language, name)")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!student || !student.active) redirect("/eleve/connexion");
  const lang = student.section?.language ?? "fr";
  return { student, admin, lang, t: studentDict(lang), sectionName: student.section?.name ?? "" };
}

/** Grace period after a student's personal deadline, for slow networks. */
export const GRACE_SECONDS = 30;

/** Personal deadline; `extraPct` is the student's extra-time accommodation (0, 25, 50, 100). */
export function deadlineFor(startedAt: string, durationSeconds: number, extraPct = 0) {
  return new Date(new Date(startedAt).getTime() + Math.round(durationSeconds * (1 + extraPct / 100)) * 1000);
}

type Admin = ReturnType<typeof createAdminClient>;

/** Accommodations set by the teacher or the learning specialist (none by default). */
export async function accommodationsFor(admin: Admin, studentId: string) {
  const { data } = await admin.from("accommodations").select("extra_time_pct, read_aloud").eq("student_id", studentId).maybeSingle();
  return { extraTimePct: data?.extra_time_pct ?? 0, readAloud: data?.read_aloud ?? false };
}

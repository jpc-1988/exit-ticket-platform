import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { teacherDict, teacherLang } from "@/lib/i18n/teacher";
import { createClient } from "@/lib/supabase/server";

export type StaffRole = "teacher" | "specialist";

/** The staff member's language and role, read once per request. */
const profileOf = cache(async (userId: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("teachers").select("language, role, display_name, is_demo").eq("id", userId).maybeSingle();
  return {
    lang: teacherLang(data?.language),
    role: (data?.role === "specialist" ? "specialist" : "teacher") as StaffRole,
    name: data?.display_name ?? "",
    /** Shared demo login for outside visitors (no invites, nightly reset, low AI cap). */
    demo: data?.is_demo === true,
  };
});

export async function requireStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role === "student") redirect("/connexion");
  const profile = await profileOf(user.id);
  return { supabase, user, ...profile, t: teacherDict(profile.lang) };
}

/** Signed-in teacher + an RLS-bound client + their language. Redirects otherwise. */
export async function requireTeacher() {
  const staff = await requireStaff();
  if (staff.role === "specialist") redirect("/specialiste");
  return staff;
}

/** Signed-in learning specialist: reads only the classes shared with her (RLS). */
export async function requireSpecialist() {
  const staff = await requireStaff();
  if (staff.role !== "specialist") redirect("/enseignant");
  return staff;
}

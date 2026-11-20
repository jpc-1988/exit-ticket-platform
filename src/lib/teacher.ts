import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { teacherDict, teacherLang } from "@/lib/i18n/teacher";
import { createClient } from "@/lib/supabase/server";

/** The teacher's working language, read once per request. */
const languageOf = cache(async (userId: string) => {
  const supabase = await createClient();
  const { data } = await supabase.from("teachers").select("language").eq("id", userId).maybeSingle();
  return teacherLang(data?.language);
});

/** Signed-in teacher + an RLS-bound client + their language. Redirects to login otherwise. */
export async function requireTeacher() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role === "student") redirect("/connexion");
  const lang = await languageOf(user.id);
  return { supabase, user, lang, t: teacherDict(lang) };
}

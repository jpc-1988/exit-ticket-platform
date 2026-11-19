import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** Signed-in teacher + an RLS-bound client. Redirects to login otherwise. */
export async function requireTeacher() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.role === "student") redirect("/connexion");
  return { supabase, user };
}

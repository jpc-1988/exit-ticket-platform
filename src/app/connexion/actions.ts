"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { teacherDict, teacherLang } from "@/lib/i18n/teacher";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; message?: string };

const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
  lang: z.string().optional(),
});

const signUpSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.email(),
  password: z.string().min(10, "password"),
  lang: z.string().optional(),
});

export async function signIn(_: FormState, formData: FormData): Promise<FormState> {
  const t = teacherDict(String(formData.get("lang") ?? "")).auth;
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.missing };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  if (error) {
    return {
      error:
        error.code === "email_not_confirmed"
          ? t.confirmFirst
          : t.wrong,
    };
  }
  if (data.user.app_metadata?.role === "student") {
    await supabase.auth.signOut();
    return { error: t.studentAccount };
  }
  redirect("/enseignant");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const lang = teacherLang(String(formData.get("lang") ?? ""));
  const all = teacherDict(lang);
  const t = all.auth;
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message === "password" ? t.passwordTooShort : all.common.invalidForm };
  }

  const origin = (await headers()).get("origin") ?? "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: `${origin}/auth/confirm`,
    },
  });
  if (error) return { error: t.signUpFailed(error.message) };

  // Email confirmation disabled in the project → already signed in.
  if (data.session) {
    if (data.user) await supabase.from("teachers").update({ language: lang }).eq("id", data.user.id);
    redirect("/enseignant");
  }
  return { message: t.accountCreated };
}

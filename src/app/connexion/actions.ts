"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type FormState = { error?: string; message?: string };

const signInSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

const signUpSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.email(),
  password: z.string().min(10, "Le mot de passe doit contenir au moins 10 caractères."),
});

export async function signIn(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Adresse e-mail ou mot de passe manquant." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return {
      error:
        error.code === "email_not_confirmed"
          ? "Confirmez d'abord votre adresse e-mail (lien envoyé à l'inscription)."
          : "Adresse e-mail ou mot de passe incorrect.",
    };
  }
  if (data.user.app_metadata?.role === "student") {
    await supabase.auth.signOut();
    return { error: "Ce compte est un compte élève." };
  }
  redirect("/enseignant");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Formulaire incomplet." };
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
  if (error) return { error: "Inscription impossible : " + error.message };

  // Email confirmation disabled in the project → already signed in.
  if (data.session) redirect("/enseignant");
  return { message: "Compte créé. Ouvrez le lien de confirmation reçu par e-mail." };
}

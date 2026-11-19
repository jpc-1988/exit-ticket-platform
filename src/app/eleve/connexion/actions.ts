"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { signInStudent } from "@/lib/auth/student-sign-in";

export type StudentFormState = { error?: string };

const schema = z.object({
  classCode: z.string().trim().min(1).max(20),
  loginCode: z.string().trim().min(1).max(40),
});

const GENERIC_ERROR = "Code de classe ou code personnel incorrect.";

export async function studentSignIn(
  _: StudentFormState,
  formData: FormData,
): Promise<StudentFormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Remplis les deux codes." };

  let result;
  try {
    result = await signInStudent(parsed.data.classCode, parsed.data.loginCode);
  } catch (e) {
    console.error(e);
    return { error: "Connexion impossible pour le moment. Préviens ton professeur." };
  }

  if (!result.ok) {
    // Slow down guessing. A durable per-class rate limit comes later.
    await new Promise((r) => setTimeout(r, 800));
    return { error: GENERIC_ERROR };
  }
  redirect("/eleve");
}

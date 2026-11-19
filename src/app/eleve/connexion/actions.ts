"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { signInStudent } from "@/lib/auth/student-sign-in";
import { studentDict } from "@/lib/i18n/student";

export type StudentFormState = { error?: string };

const schema = z.object({
  classCode: z.string().trim().min(1).max(20),
  loginCode: z.string().trim().min(1).max(40),
});

export async function studentSignIn(
  _: StudentFormState,
  formData: FormData,
): Promise<StudentFormState> {
  const t = studentDict(String(formData.get("lang") ?? "fr"));
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.fillBoth };

  let result;
  try {
    result = await signInStudent(parsed.data.classCode, parsed.data.loginCode);
  } catch (e) {
    console.error(e);
    return { error: t.signInUnavailable };
  }

  if (!result.ok) {
    // Slow down guessing. A durable per-class rate limit comes later.
    await new Promise((r) => setTimeout(r, 800));
    return { error: t.wrongCodes };
  }
  redirect("/eleve");
}

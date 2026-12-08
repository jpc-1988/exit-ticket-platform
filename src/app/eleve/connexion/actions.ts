"use server";

import { headers } from "next/headers";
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
    result = await signInStudent(parsed.data.classCode, parsed.data.loginCode, clientIp(await headers()));
  } catch (e) {
    console.error(e);
    return { error: t.signInUnavailable };
  }

  if (!result.ok) {
    // The durable limit is in the database; the delay only slows a single client down.
    await new Promise((r) => setTimeout(r, 800));
    return { error: "blocked" in result ? t.tooManyAttempts : t.wrongCodes };
  }
  redirect("/eleve");
}

/** Vercel sets x-forwarded-for; its first entry is the client. */
function clientIp(h: Headers) {
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
}

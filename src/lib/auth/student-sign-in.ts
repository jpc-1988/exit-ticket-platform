import "server-only";
import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Student sign-in without email or password.
 *
 * 1. Match class code + personal login code to an active student (service role).
 * 2. On first sign-in, create a Supabase Auth user for that student with a
 *    synthetic address derived from the pseudonymous student id (no name in it)
 *    and app_metadata.role = "student".
 * 3. Mint a one-time token server-side and redeem it into the cookie session.
 *    Nothing is emailed.
 *
 * Every attempt first goes through a durable rate limit in the database
 * (failed attempts per class code and per client IP, see migration
 * 20261208050000). A blocked attempt does not even check the codes.
 */
export async function signInStudent(classCode: string, loginCode: string, clientIp: string | null) {
  const admin = createAdminClient();
  const code = normalizeClassCode(classCode);

  // The generated types cannot express SQL nulls in RPC args/returns: a null
  // IP hash skips the per-IP limit, a null result means "blocked".
  const { data, error: throttleErr } = await admin.rpc("student_login_attempt", {
    p_class_code: code,
    p_ip_hash: (clientIp ? hashIp(clientIp) : null) as string,
  });
  if (throttleErr) throw new Error(`Student login throttle failed: ${throttleErr.message}`);
  const attempt = data as number | null;
  if (attempt === null) return { ok: false as const, blocked: true as const };

  const result = await checkAndSignIn(admin, code, loginCode);
  // A successful sign-in is not a failure: remove it from the count.
  if (result.ok) await admin.rpc("student_login_succeeded", { p_attempt: attempt });
  return result;
}

async function checkAndSignIn(admin: ReturnType<typeof createAdminClient>, classCode: string, loginCode: string) {
  const { data: section } = await admin
    .from("sections")
    .select("id")
    .eq("class_code", classCode)
    .maybeSingle();
  if (!section) return { ok: false as const };

  const { data: student } = await admin
    .from("students")
    .select("id, auth_user_id, active")
    .eq("section_id", section.id)
    .eq("login_code", normalizeLoginCode(loginCode))
    .maybeSingle();
  if (!student || !student.active) return { ok: false as const };

  const email = studentAuthEmail(student.id);

  if (!student.auth_user_id) {
    const { data: created, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { role: "student" },
    });
    if (error || !created.user) throw new Error(`Student auth user creation failed: ${error?.message}`);
    const { error: linkError } = await admin
      .from("students")
      .update({ auth_user_id: created.user.id })
      .eq("id", student.id);
    if (linkError) throw new Error(`Student link failed: ${linkError.message}`);
  }

  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (linkErr || !link.properties?.hashed_token) {
    throw new Error(`Student token generation failed: ${linkErr?.message}`);
  }

  const supabase = await createClient();
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    type: "email",
    token_hash: link.properties.hashed_token,
  });
  if (verifyErr) throw new Error(`Student session creation failed: ${verifyErr.message}`);

  return { ok: true as const };
}

export function normalizeClassCode(code: string) {
  return code.replace(/\s+/g, "").toUpperCase();
}

export function normalizeLoginCode(code: string) {
  return code.trim().toLowerCase();
}

/**
 * Client IPs are stored only as a keyed hash (and deleted after 24 h): enough
 * to count attempts from one address, not to recover it.
 */
function hashIp(ip: string) {
  return createHmac("sha256", process.env.SUPABASE_SECRET_KEY ?? "").update(ip).digest("hex").slice(0, 32);
}

/** Synthetic, non-deliverable address. Contains only the pseudonymous id. */
export function studentAuthEmail(studentId: string) {
  return `s-${studentId}@students.invalid`;
}

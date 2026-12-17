// Checks that the demo teacher login sees nothing but its own content (docs/demo-account.md).
//
//   node scripts/demo-isolation-check.mjs <supabase url> <publishable key> <demo email> <demo password> [--probe-writes]
//
// Signs in as the demo teacher with the public key, the same way the browser
// does, reads every table it can and checks that each visible row belongs to
// the demo teacher. Read-only by default, so it can run against production.
// --probe-writes also tries what a visitor must not be able to do (create an
// invite, change the password, delete the snapshot's deck files) and checks
// that each attempt has no effect. Exit code 1 on any failure.
import { createClient } from "@supabase/supabase-js";

const [url, key, email, password, flag] = process.argv.slice(2);
if (!url || !key || !email || !password) {
  console.error("usage: node scripts/demo-isolation-check.mjs <url> <publishable key> <email> <password> [--probe-writes]");
  process.exit(2);
}
const probeWrites = flag === "--probe-writes";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(url, key, opts);
const failures = [];
const ok = (msg) => console.log(`  ok    ${msg}`);
const fail = (msg) => {
  failures.push(msg);
  console.log(`  FAIL  ${msg}`);
};

const { data: auth, error: authError } = await db.auth.signInWithPassword({ email, password });
if (authError) {
  console.error("Sign-in failed:", authError.message);
  process.exit(1);
}
const me = auth.user.id;
console.log(`Signed in as ${email} (${me})`);

async function all(table, columns) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}
function check(table, rows, owned, describe) {
  const stray = rows.filter((r) => !owned(r));
  if (stray.length) fail(`${table}: ${stray.length} of ${rows.length} visible rows belong to someone else (${describe(stray[0])})`);
  else ok(`${table}: ${rows.length} visible rows, all the demo teacher's`);
}
const ids = (rows) => new Set(rows.map((r) => r.id));

console.log("\nReads");
const teachers = await all("teachers", "id, is_demo");
check("teachers", teachers, (r) => r.id === me, (r) => r.id);
if (!teachers.find((t) => t.id === me)?.is_demo) fail("the signed-in account is not marked is_demo");

const courses = await all("courses", "id, teacher_id");
check("courses", courses, (r) => r.teacher_id === me, (r) => r.id);
const C = ids(courses);
const units = await all("units", "id, course_id");
check("units", units, (r) => C.has(r.course_id), (r) => r.id);
const U = ids(units);
for (const t of ["materials", "slides"]) check(t, await all(t, "id, unit_id"), (r) => U.has(r.unit_id), (r) => r.id);
const sections = await all("sections", "id, course_id");
check("sections", sections, (r) => C.has(r.course_id), (r) => r.id);
const S = ids(sections);
const students = await all("students", "id, section_id");
check("students", students, (r) => S.has(r.section_id), (r) => r.id);
const ST = ids(students);
const sessions = await all("sessions", "id, section_id");
check("sessions", sessions, (r) => S.has(r.section_id), (r) => r.id);
const Q = ids(sessions);
for (const t of ["items", "exercise_sets"]) check(t, await all(t, "id, session_id"), (r) => Q.has(r.session_id), (r) => r.id);
for (const t of ["session_absences", "submissions", "objective_scores", "quiz_results"])
  check(t, await all(t, "session_id, student_id"), (r) => Q.has(r.session_id) && ST.has(r.student_id), (r) => `${r.session_id}/${r.student_id}`);
const items = ids(await all("items", "id"));
check("responses", await all("responses", "item_id, student_id"), (r) => items.has(r.item_id) && ST.has(r.student_id), (r) => r.item_id);
const sets = ids(await all("exercise_sets", "id"));
const assignments = await all("assignments", "id, exercise_set_id, student_id");
check("assignments", assignments, (r) => sets.has(r.exercise_set_id) && ST.has(r.student_id), (r) => r.id);
const A = ids(assignments);
check("rechecks", await all("rechecks", "id, assignment_id"), (r) => A.has(r.assignment_id), (r) => r.id);
check("flags", await all("flags", "id, teacher_id"), (r) => r.teacher_id === me, (r) => r.id);
check("reports", await all("reports", "id, section_id"), (r) => S.has(r.section_id), (r) => r.id);
check("ai_feedback", await all("ai_feedback", "id, teacher_id, session_id"), (r) => r.teacher_id === me && Q.has(r.session_id), (r) => r.id);
for (const t of ["support_status", "accommodations"]) check(t, await all(t, "student_id"), (r) => ST.has(r.student_id), (r) => r.student_id);
check("support_notes", await all("support_notes", "id, student_id"), (r) => ST.has(r.student_id), (r) => r.id);
check("access_log", await all("access_log", "id, actor_id"), (r) => r.actor_id === me, (r) => r.id);
check("invites", await all("invites", "code, created_by"), (r) => r.created_by === me, (r) => r.code);
check("teacher_specialists", await all("teacher_specialists", "teacher_id, specialist_id"), (r) => r.teacher_id === me || r.specialist_id === me, (r) => r.teacher_id);
check("section_shares", await all("section_shares", "section_id"), (r) => S.has(r.section_id), (r) => r.section_id);
check("year_closures", await all("year_closures", "id, teacher_id"), (r) => r.teacher_id === me, (r) => r.id);
check("ai_spend_carry", await all("ai_spend_carry", "teacher_id"), (r) => r.teacher_id === me, (r) => r.teacher_id);
const stats = await all("item_answer_stats", "item_id");
check("item_answer_stats", stats, (r) => items.has(r.item_id), (r) => r.item_id);

const { data: folders, error: listError } = await db.storage.from("materials").list("", { limit: 1000 });
if (listError) fail(`storage list: ${listError.message}`);
else check("storage materials/ folders", folders, (f) => f.name === me, (f) => f.name);

if (probeWrites) {
  console.log("\nWrites a visitor must not be able to make");
  const { error: inviteError } = await db.from("invites").insert({ code: "DEMOPROB", role: "teacher", created_by: me, note: "isolation probe" });
  if (inviteError) ok(`create a teacher invite: refused (${inviteError.message})`);
  else {
    fail("create a teacher invite: ACCEPTED");
    await db.from("invites").delete().eq("code", "DEMOPROB");
  }

  const { error: pwError } = await db.auth.updateUser({ password: `${password}-changed-by-probe` });
  const again = createClient(url, key, opts);
  const { error: oldPwError } = await again.auth.signInWithPassword({ email, password });
  if (!oldPwError) ok(`change the password: no effect, the shared password still works${pwError ? ` (${pwError.message})` : ""}`);
  else fail("change the password: the shared password no longer works (run private.demo_reset to restore it)");

  const { data: mats } = await db.from("materials").select("metadata");
  const paths = mats.flatMap((m) => (m.metadata?.chunks ?? []).map((c) => c.path));
  if (paths.length) {
    await db.storage.from("materials").remove([paths[0]]);
    const { error: dlError } = await db.storage.from("materials").download(paths[0]);
    if (!dlError) ok("delete a deck file of the demo snapshot: no effect");
    else fail(`delete a deck file of the demo snapshot: it is gone (${dlError.message})`);
  }

  const other = "00000000-0000-4000-8000-0000000000aa";
  const { data: hijack } = await db.from("courses").update({ teacher_id: other }).eq("teacher_id", me).select("id");
  if (!hijack?.length) ok("hand a course to another teacher: refused");
  else fail("hand a course to another teacher: ACCEPTED");
}

console.log(failures.length ? `\n${failures.length} failure(s).` : "\nAll checks passed.");
process.exit(failures.length ? 1 : 0);

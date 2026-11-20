import type { SupabaseClient } from "@supabase/supabase-js";
import { errorIndex } from "@/lib/errors";
import { teacherDict } from "@/lib/i18n/teacher";
import { reviewOf } from "@/lib/review";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/**
 * Students to see after a quiz, computed by code (names never go to the AI):
 * two failed re-checks not yet seen, mandatory practice late, and errors
 * still there on this quiz's review questions.
 */
export async function studentsToSee(db: Client, sessionId: string, nowMs: number, lang = "fr") {
  const t = teacherDict(lang).toSee;
  const { data: s } = await db
    .from("sessions")
    .select(
      "id, items(id, review_of), submissions(student_id), exercise_sets(mandatory, assignments(student_id, status, optional, due_at)), section:sections(students(id, first_name, last_initial))",
    )
    .eq("id", sessionId)
    .maybeSingle();
  if (!s) return [];
  const students = s.section?.students ?? [];
  const name = (id: string) => {
    const st = students.find((x) => x.id === id);
    return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
  };
  const href = (id: string) => `/enseignant/sessions/${s.id}/eleves/${id}`;
  const out: { id: string; name: string; why: string; href: string; afterReview?: boolean }[] = [];

  const { data: flags } = await db.from("flags").select("student_id").eq("kind", "recheck_failed").eq("session_id", s.id).is("resolved_at", null);
  for (const f of flags ?? []) if (f.student_id) out.push({ id: f.student_id, name: name(f.student_id), why: t.failedTwice, href: href(f.student_id) });

  for (const a of s.exercise_sets.filter((e) => e.mandatory).flatMap((e) => e.assignments)) {
    if (a.optional || a.status === "completed" || !a.due_at || Date.parse(a.due_at) >= nowMs) continue;
    out.push({ id: a.student_id, name: name(a.student_id), why: a.status === "in_progress" ? t.lateStarted : t.lateNotDone, href: href(a.student_id) });
  }

  // Review questions of this quiz: who still has the earlier error.
  const review = s.items.filter((i) => reviewOf(i.review_of));
  if (review.length) {
    const earlierIds = [...new Set(review.map((i) => reviewOf(i.review_of)!.session_id))];
    const [{ data: earlier }, { data: responses }] = await Promise.all([
      db.from("sessions").select("id, errors, items(objective_key, misconceptions), quiz_results(student_id, errors)").in("id", earlierIds),
      db.from("responses").select("item_id, student_id, score").in("item_id", review.map((i) => i.id)),
    ]);
    const present = new Set(s.submissions.map((x) => x.student_id));
    for (const it of review) {
      const ro = reviewOf(it.review_of)!;
      const src = (earlier ?? []).find((e) => e.id === ro.session_id);
      if (!src) continue;
      const short = errorIndex(src.errors, src.items).short(ro.error_key);
      for (const r of src.quiz_results.filter((x) => x.errors.includes(ro.error_key) && present.has(x.student_id))) {
        const score = Number((responses ?? []).find((x) => x.item_id === it.id && x.student_id === r.student_id)?.score ?? 0);
        if (score < 1) out.push({ id: r.student_id, name: name(r.student_id), why: t.stillAfterReview(short), afterReview: true, href: href(r.student_id) });
      }
    }
  }

  // One line per student, reasons joined.
  const merged = new Map<string, { name: string; why: string[]; href: string; afterReview: boolean }>();
  for (const o of out) {
    const m = merged.get(o.id) ?? { name: o.name, why: [], href: o.href, afterReview: false };
    if (!m.why.includes(o.why)) m.why.push(o.why);
    if (o.afterReview) m.afterReview = true;
    merged.set(o.id, m);
  }
  return [...merged.values()].map((m) => ({ name: m.name, why: m.why.join(" ; "), href: m.href, afterReview: m.afterReview })).sort((a, b) => a.name.localeCompare(b.name));
}

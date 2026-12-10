import "server-only";
import type { Usage } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { teacherDict } from "@/lib/i18n/teacher";
import { generateExerciseSet, MINUTES, type MissedItem } from "@/lib/ai/exercises";
import { buildLessonContext } from "@/lib/ai/lesson-context";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { errorIndex, type ErrorIndex } from "@/lib/errors";
import { planExercises, type PlanEntry } from "./plan";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Release date of a held set's assignments (« Relire avant envoi »): far in
 * the future, so RLS and the student pages (release_at <= now) hide them until
 * the teacher sends the set. A real date, not 'infinity', so JS dates parse it.
 */
export const HELD_UNTIL = "9999-12-31T00:00:00.000Z";

/** Sets generated per call: each call must finish inside one function run. */
const PER_CALL = 4;

export type SyncResult = { generated: number; remaining: number; failed: string[] };

/** A run holds the claim this long at most (a function run lasts 300 s at most). */
const CLAIM_MS = 300_000;
/** A run starts another batch only this soon after it started, so it ends inside its function run. */
const MORE_BATCHES_MS = 60_000;

export type PracticeRun = SyncResult & { busy: boolean };

/**
 * Write and assign a closed quiz's practice, holding a claim so that two runs
 * (the run started at close, the quiz page, the class page) never write the
 * same sets at once. `busy` = another run holds it: nothing was done.
 */
export async function runPractice(admin: Admin, sessionId: string, { oneBatch = false }: { oneBatch?: boolean } = {}): Promise<PracticeRun> {
  const started = Date.now();
  const cutoff = new Date(started - CLAIM_MS).toISOString();
  const { data: claimed } = await admin
    .from("sessions")
    .update({ exercises_claimed_at: new Date(started).toISOString() })
    .eq("id", sessionId)
    .eq("status", "closed")
    .or(`exercises_claimed_at.is.null,exercises_claimed_at.lt.${cutoff}`)
    .select("id");
  if (!claimed?.length) return { busy: true, generated: 0, remaining: 0, failed: [] };

  const total: PracticeRun = { busy: false, generated: 0, remaining: 0, failed: [] };
  try {
    for (;;) {
      const res = await syncExercises(admin, sessionId);
      total.generated += res.generated;
      total.remaining = res.remaining;
      total.failed.push(...res.failed);
      if (oneBatch || !res.remaining || res.failed.length || !res.generated || Date.now() - started > MORE_BATCHES_MS) break;
    }
  } catch (e) {
    // Shown on the quiz page with « Réessayer »; the class page does not retry a failed run.
    console.error("[practice]", e);
    const message = e instanceof Error ? e.message : String(e);
    total.failed.push(message);
    await admin.from("sessions").update({ exercises_status: "failed", exercises_error: message }).eq("id", sessionId);
  } finally {
    await admin.from("sessions").update({ exercises_claimed_at: null }).eq("id", sessionId);
  }
  return total;
}

/**
 * Bring a closed quiz's practice up to date with its tiers:
 * 1. generate missing exercise sets (a few per call; the caller loops);
 * 2. make each set's assignments match its group: add newcomers, remove
 *    students moved out (only if they have not started).
 * Assignments are released immediately, unless the class reviews practice
 * first (« Relire avant envoi »: held until the teacher sends the set);
 * mandatory ones are due at the quiz's due_at (start of the next class).
 */
async function syncExercises(admin: Admin, sessionId: string): Promise<SyncResult> {
  const { data: session, error } = await admin
    .from("sessions")
    .select("id, unit_id, slide_from, slide_to, voice_note, settings, objectives, errors, due_at, section:sections(review_practice, course:courses(teacher_id)), generation, items(*), quiz_results(*), exercise_sets(id, objective_key, tier, group_key, held, withheld)")
    .eq("id", sessionId)
    .single();
  if (error || !session) throw new Error("Quiz introuvable.");

  const errorsIdx = errorIndex(session.errors, session.items);
  const plan = planExercises(session.quiz_results, errorsIdx.objective);
  const key = (e: { objective_key: string; tier: string; group_key: string }) => `${e.objective_key}|${e.tier}|${e.group_key}`;
  const existing = new Map(session.exercise_sets.map((s) => [key(s), s.id]));
  // « Relire avant envoi »: sets wait for the teacher; withheld sets are never assigned.
  const held = new Set(session.exercise_sets.filter((s) => s.held).map((s) => s.id));
  const withheld = new Set(session.exercise_sets.filter((s) => s.withheld).map((s) => s.id));
  const reviewFirst = session.section?.review_practice ?? false;
  const quizPrompts = [...session.items]
    .filter((i) => !i.excluded && !i.is_spaced_review)
    .sort((a, b) => a.position - b.position)
    .map((i) => i.prompt);
  const missing = plan.filter((e) => !existing.has(key(e)));
  const batch = missing.slice(0, PER_CALL);

  const settings = (session.settings ?? {}) as { language?: string; document_ids?: string[]; teacher_language?: string };
  const tt = teacherDict(settings.teacher_language).ai;
  const objectives = (session.objectives as { key: string; label: string }[]) ?? [];
  const usage: Usage[] = [];
  const failed: string[] = [];

  if (batch.length) {
    const ctx = await buildLessonContext(admin, {
      unitId: session.unit_id,
      from: session.slide_from,
      to: session.slide_to,
      teacherNote: session.voice_note,
      documentIds: settings.document_ids ?? [],
    });
    const { data: responses } = await admin
      .from("responses")
      .select("item_id, student_id, answer, score")
      .in("item_id", session.items.map((i) => i.id));

    const one = async (entry: PlanEntry) => {
      try {
        const res = await generateExerciseSet(ctx, {
          language: settings.language ?? "fr",
          teacherLanguage: settings.teacher_language ?? "fr",
          entry,
          objectives,
          errors: entry.errorKeys.map((k) => ({ label: errorsIdx.label(k), objective: errorsIdx.objective(k) })),
          missed: missedItems(session.items, responses ?? [], entry, errorsIdx),
          quizPrompts,
        });
        usage.push(...res.usage);
        const { data: set, error: insErr } = await admin
          .from("exercise_sets")
          .insert({
            session_id: sessionId,
            objective_key: entry.objective_key,
            tier: entry.tier,
            group_key: entry.group_key,
            misconception_group: entry.group_key,
            misconceptions: entry.errorKeys.map((k) => errorsIdx.label(k)),
            mandatory: entry.tier === "not_understood",
            minutes: MINUTES[entry.tier],
            content: res.content as NonNullable<Json>,
            checker_passed: res.checkerPassed,
            checker_note: res.checkerNote ?? null,
            generation: res.log as unknown as Json,
            held: reviewFirst,
          })
          .select("id")
          .single();
        if (insErr) throw new Error(insErr.message);
        existing.set(key(entry), set.id);
        if (reviewFirst) held.add(set.id);
        // Still faulty after the targeted corrections: published (no review step). The teacher is told
        // only when it could teach something wrong; form leftovers stay on the Quality page.
        const teacherId = session.section?.course?.teacher_id;
        if (res.flagTeacher && teacherId) {
          await admin.from("flags").insert({
            teacher_id: teacherId,
            kind: "bad_exercise",
            session_id: sessionId,
            note: tt.badExercise(res.content.rounds[0]?.title ?? "", res.checkerNote ?? null),
            // Shown as one line (the title) with the reviewer's note behind a click.
            details: { title: res.content.rounds[0]?.title ?? "", problem: res.checkerNote ?? null },
          });
        }
      } catch (e) {
        console.error(e);
        failed.push(`${entry.objective_key} · ${entry.tier} · ${entry.group_key} : ${e instanceof Error ? e.message : tt.failed}`);
      }
    };

    // First set alone so the lesson context is cached, then the rest in parallel.
    await one(batch[0]);
    await Promise.all(batch.slice(1).map(one));
  }

  // Tiers may have changed while the sets were written (« Niveau » changed by the teacher):
  // assign from the current results, and count what is still missing from them.
  let current = plan;
  if (batch.length) {
    const { data: results } = await admin.from("quiz_results").select("*").eq("session_id", sessionId);
    if (results) current = planExercises(results, errorsIdx.objective);
  }
  await syncAssignments(admin, current, existing, key, session.due_at, held, withheld);

  // Read again: a concurrent cost update would otherwise be lost.
  const { data: fresh } = await admin.from("sessions").select("generation").eq("id", sessionId).single();
  const gen = (fresh?.generation ?? session.generation ?? {}) as { exercises_cost_usd?: number };
  const remaining = current.filter((e) => !existing.has(key(e))).length;
  await admin
    .from("sessions")
    .update({
      exercises_status: remaining ? (failed.length ? "failed" : "generating") : "done",
      exercises_error: failed.length ? failed.join("\n") : null,
      generation: { ...gen, exercises_cost_usd: Number(((gen.exercises_cost_usd ?? 0) + estimateCostUsd(usage)).toFixed(4)) } as NonNullable<Json>,
    })
    .eq("id", sessionId);

  return { generated: batch.length - failed.length, remaining, failed };
}

async function syncAssignments(
  admin: Admin,
  plan: PlanEntry[],
  sets: Map<string, string>,
  key: (e: PlanEntry) => string,
  dueAt: string | null,
  held: Set<string>,
  withheld: Set<string>,
) {
  const setIds = [...sets.values()];
  if (!setIds.length) return;
  const { data: current } = await admin
    .from("assignments")
    .select("id, exercise_set_id, student_id, status, optional")
    .in("exercise_set_id", setIds);
  const now = new Date().toISOString();

  const wanted = new Set<string>();
  const inserts: { exercise_set_id: string; student_id: string; due_at: string | null; release_at: string; optional: boolean }[] = [];
  for (const entry of plan) {
    const setId = sets.get(key(entry));
    if (!setId || withheld.has(setId)) continue;
    const people = [
      ...entry.studentIds.map((id) => ({ id, optional: false })),
      ...entry.optionalStudentIds.map((id) => ({ id, optional: true })),
    ];
    for (const p of people) {
      wanted.add(`${setId}|${p.id}`);
      const existing = current?.find((a) => a.exercise_set_id === setId && a.student_id === p.id);
      if (!existing) {
        // Optional practice has no due date.
        inserts.push({ exercise_set_id: setId, student_id: p.id, due_at: p.optional ? null : dueAt, release_at: held.has(setId) ? HELD_UNTIL : now, optional: p.optional });
      } else if (existing.optional !== p.optional && existing.status === "assigned") {
        // The teacher moved the student between fragile and not understood.
        await admin.from("assignments").update({ optional: p.optional, due_at: p.optional ? null : dueAt }).eq("id", existing.id);
      }
    }
  }
  if (inserts.length) await admin.from("assignments").insert(inserts);

  // Students the teacher moved elsewhere lose practice they have not started.
  const stale = (current ?? []).filter((a) => !wanted.has(`${a.exercise_set_id}|${a.student_id}`) && a.status === "assigned");
  if (stale.length) await admin.from("assignments").delete().in("id", stale.map((a) => a.id));
}

/**
 * The quiz questions this group got wrong most, those tied to the targeted
 * errors first: what was asked, the right answer, the group's most common
 * wrong answer.
 */
function missedItems(
  items: { id: string; objective_key: string; type: string; prompt: string; source_slides: number[]; options: Json; correct_option: number | null; rubric: Json; misconceptions: Json; explanation: string | null; excluded: boolean; is_spaced_review: boolean }[],
  responses: { item_id: string; student_id: string; answer: Json; score: number | null }[],
  entry: PlanEntry,
  errorsIdx: ErrorIndex,
): MissedItem[] {
  const group = new Set(entry.studentIds);
  return items
    .filter((i) => !i.excluded && !i.is_spaced_review)
    .map((i) => {
      const rs = responses.filter((r) => r.item_id === i.id && group.has(r.student_id));
      const failure = entry.studentIds.reduce((sum, sid) => sum + 1 - Number(rs.find((r) => r.student_id === sid)?.score ?? 0), 0) / entry.studentIds.length;
      const options = (i.options as string[] | null) ?? [];
      const counts = new Map<number, number>();
      for (const r of rs) {
        const c = (r.answer as { choice?: number }).choice;
        if (c !== undefined && c !== i.correct_option) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      const linked = i.type === "mcq" && options.some((_, k) => k !== i.correct_option && entry.errorKeys.includes(errorsIdx.keyOf(i, k) ?? ""));
      return {
        item: {
          prompt: i.prompt,
          correct: i.type === "mcq" ? (options[i.correct_option ?? 0] ?? "") : ((i.rubric as { expected?: string } | null)?.expected ?? ""),
          explanation: i.explanation ?? "",
          frequentWrong: top ? options[top[0]] : undefined,
          slides: i.source_slides.length ? i.source_slides : undefined,
        },
        failure,
        linked,
      };
    })
    .filter((x) => x.linked || x.failure >= 0.5)
    .sort((a, b) => Number(b.linked) - Number(a.linked) || b.failure - a.failure)
    .slice(0, 5)
    .map((x) => x.item);
}

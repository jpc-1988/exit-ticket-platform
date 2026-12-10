import "server-only";
import { teacherDict } from "@/lib/i18n/teacher";
import { z } from "zod";
import { generateObject, type Usage } from "@/lib/ai/client";
import { matchGrades } from "@/lib/grading-check";
import { estimateCostUsd } from "@/lib/ai/cost";
import { MODELS } from "@/lib/ai/models";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditItems, keySuspectNote } from "@/lib/item-audit";
import { errorIndex, type CatalogueError } from "@/lib/errors";
import { itemsToExclude, scoreLookup, scoreQuiz } from "@/lib/scoring-core";
import type { Json, TablesInsert } from "@/lib/supabase/database.types";

type Admin = ReturnType<typeof createAdminClient>;
type Rubric = { expected: string; full_credit: string; partial_credit: string };

export { ITEM_ANALYSIS_MIN_N } from "@/lib/scoring-core";

export type FinalizeSummary = {
  graded_short_answers: number;
  /** Open answers the grader did not return twice: left for the teacher. */
  ungraded_short_answers: number;
  excluded_items: { position: number; reason: string }[];
  students_scored: number;
  cost_usd: number;
};

/**
 * Runs when the teacher closes a quiz:
 * 1. grade short answers against their rubric (model, pseudonymous ids only);
 * 2. count unanswered items as 0 for students who took the quiz;
 * 3. item analysis: exclude items that strong students miss;
 * 4. the error behind each wrong answer (catalogue keys);
 * 5. each student's level on the whole quiz, and their errors ranked;
 * 6. per-objective scores for the class report.
 * Steps 2–6 are deterministic code.
 * Absent students and students who never joined get no scores at all.
 */
export async function finalizeSession(admin: Admin, sessionId: string): Promise<FinalizeSummary> {
  const { data: session, error } = await admin
    .from("sessions")
    .select("id, generation, errors, settings, section:sections(passed_threshold, fragile_threshold, course:courses(teacher_id)), items(*), submissions(student_id)")
    .eq("id", sessionId)
    .single();
  if (error || !session?.section?.course) throw new Error("Quiz introuvable.");
  const tAi = teacherDict((session.settings as { teacher_language?: string } | null)?.teacher_language).ai;
  // Thresholds are the class's at scoring time (the teacher may adjust and re-run).
  const course = {
    teacher_id: session.section.course.teacher_id,
    passed_threshold: session.section.passed_threshold,
    fragile_threshold: session.section.fragile_threshold,
  };

  const participants = session.submissions.map((s) => s.student_id);
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const errorsIdx = errorIndex(session.errors, items);
  const usage: Usage[] = [];

  const { data: responseRows } = await admin
    .from("responses")
    .select("item_id, student_id, answer, score, graded_by, error_key")
    .in("item_id", items.map((i) => i.id));
  const responses = responseRows ?? [];

  // ---- 1. short answers
  let graded = 0;
  let ungraded = 0;
  for (const item of items.filter((i) => i.type === "short")) {
    // Answers already graded, by the model or checked by the teacher, are never regraded.
    const toGrade = responses.filter((r) => r.item_id === item.id && r.graded_by !== "model" && r.graded_by !== "teacher");
    const empty = toGrade.filter((r) => !((r.answer as { text?: string }).text ?? "").trim());
    const filled = toGrade.filter((r) => !empty.includes(r));
    for (const r of empty) {
      r.score = 0;
      r.graded_by = "model";
      r.error_key = null;
    }
    if (filled.length) {
      // Errors of this item's objective first; the grader may use any key of the catalogue.
      const catalogue = [...errorsIdx.catalogue].sort((a, b) => Number(b.objective_key === item.objective_key) - Number(a.objective_key === item.objective_key));
      const texts = filled.map((r) => (r.answer as { text: string }).text);
      // Answers are numbered 1…n: no student id reaches the model, and a grade read back by
      // number cannot be lost to a miscopied 36-character id. Missing ones are asked again once.
      const first = matchGrades(texts.length, await gradeShortAnswers(item.prompt, item.rubric as Rubric, catalogue, texts.map((text, i) => ({ id: String(i + 1), text })), usage));
      const grades = first.byIndex;
      if (first.missing.length) {
        const again = await gradeShortAnswers(item.prompt, item.rubric as Rubric, catalogue, first.missing.map((i, k) => ({ id: String(k + 1), text: texts[i] })), usage);
        const second = matchGrades(first.missing.length, again);
        second.byIndex.forEach((g, k) => grades.set(first.missing[k], g));
      }
      filled.forEach((r, i) => {
        const g = grades.get(i);
        if (!g) {
          // Still no grade: left ungraded (counts 0 until graded), shown to the teacher in « Par question »,
          // and sent again at the next « Recalculer les niveaux ». Never a 0 recorded as the model's.
          r.score = null;
          r.graded_by = null;
          r.error_key = null;
          ungraded++;
          return;
        }
        r.score = g.score;
        r.graded_by = "model";
        r.error_key = g.score < 1 && g.error_key && errorsIdx.isKnown(g.error_key) ? g.error_key : null;
        graded++;
      });
    }
    const updates = [...empty, ...filled];
    if (updates.length) {
      const { error: upErr } = await admin.from("responses").upsert(
        updates.map((r) => ({ item_id: r.item_id, student_id: r.student_id, answer: r.answer, score: r.score, graded_by: r.graded_by, error_key: r.error_key })),
        { onConflict: "item_id,student_id" },
      );
      if (upErr) throw new Error(upErr.message);
    }
  }

  // ---- 2. score matrix (unanswered = 0)
  const score = scoreLookup(responses);

  // ---- 3. item analysis on today's items (spaced review is reported, not tiered)
  const todays = items.filter((i) => !i.is_spaced_review);
  const excluded: FinalizeSummary["excluded_items"] = [];
  for (const v of itemsToExclude(todays.filter((i) => !i.excluded), participants, score)) {
    const reason = v.kind === "ambiguous" ? tAi.ambiguous(v.d.toFixed(2)) : tAi.tooHard(Math.round(v.p * 100));
    v.item.excluded = true;
    v.item.exclusion_reason = reason;
    excluded.push({ position: v.item.position, reason });
    await admin.from("items").update({ excluded: true, exclusion_reason: reason }).eq("id", v.item.id);
    await admin.from("flags").insert({ teacher_id: course.teacher_id, kind: "bad_item", session_id: sessionId, item_id: v.item.id, note: reason });
  }

  // ---- 3b. a wrong option chosen more often than the key: maybe a wrong key.
  // Flagged for the teacher (« À suivre »), never changed automatically.
  const { data: known } = await admin.from("flags").select("item_id").eq("kind", "bad_item").eq("session_id", sessionId);
  for (const a of auditItems(todays.filter((i) => i.type === "mcq" && !i.excluded), responses)) {
    if (!a.flags.includes("key") || (known ?? []).some((k) => k.item_id === a.item_id)) continue;
    const top = a.options.filter((o) => !o.correct).sort((x, y) => y.count - x.count)[0];
    // The rule cannot tell a wrong key from a wrong idea most of the class shares:
    // when that option carries a catalogue error, the note names it.
    const item = todays.find((i) => i.id === a.item_id);
    const key = item ? errorsIdx.keyOf(item, a.options.indexOf(top)) : null;
    const commonError = key && errorsIdx.isKnown(key) ? errorsIdx.short(key) : null;
    await admin.from("flags").insert({
      teacher_id: course.teacher_id,
      kind: "bad_item",
      session_id: sessionId,
      item_id: a.item_id,
      note: keySuspectNote(tAi, a.position, top.text, Math.round((top.count / a.n) * 100), commonError),
    });
  }

  // ---- 4–6. errors, the level on the whole quiz (2 items per objective are too few
  // to classify a student), per-objective scores for the class report only.
  const { results: scoredResults, objectives } = scoreQuiz({
    participants,
    items: todays.filter((i) => !i.excluded),
    responses,
    thresholds: course,
    errors: errorsIdx,
  });
  const results: TablesInsert<"quiz_results">[] = scoredResults.map((r) => ({ session_id: sessionId, ...r }));
  if (results.length) {
    // tier_override is not in the payload, so a teacher's override survives a re-run.
    const { error: qrErr } = await admin.from("quiz_results").upsert(results, { onConflict: "session_id,student_id" });
    if (qrErr) throw new Error(qrErr.message);
  }
  const rows: TablesInsert<"objective_scores">[] = objectives.map((o) => ({ session_id: sessionId, ...o }));
  if (rows.length) {
    const { error: osErr } = await admin.from("objective_scores").upsert(rows, { onConflict: "session_id,student_id,objective_key" });
    if (osErr) throw new Error(osErr.message);
  }

  const summary: FinalizeSummary = {
    graded_short_answers: graded,
    ungraded_short_answers: ungraded,
    excluded_items: excluded,
    students_scored: participants.length,
    cost_usd: Number(estimateCostUsd(usage).toFixed(4)),
  };
  await admin
    .from("sessions")
    .update({ generation: { ...(session.generation as object), finalize: { ...summary, calls: usage, at: new Date().toISOString() } } as NonNullable<Json> })
    .eq("id", sessionId);
  return summary;
}

const gradeSchema = z.object({
  grades: z.array(
    z.object({
      id: z.string(),
      score: z.enum(["0", "0.5", "1"]).describe('"1" full credit, "0.5" partial credit, "0" no credit.'),
      error_key: z.string().describe('If the score is below "1": key of the catalogue error the answer shows, or "" if none clearly fits.'),
    }),
  ),
});

async function gradeShortAnswers(
  prompt: string,
  rubric: Rubric,
  catalogue: CatalogueError[],
  answers: { id: string; text: string }[],
  usage: Usage[],
) {
  // Answers are numbered 1…n by the caller; no names or student ids reach the model.
  const { data, usage: u } = await generateObject({
    model: MODELS.fast,
    system: `You grade short answers written by middle-school students (in their working language) against a rubric. Be fair and consistent: judge understanding, not spelling or style. Give "1" for full credit, "0.5" for partial credit, "0" otherwise, exactly as the rubric defines. Grade every answer, using its id. For an answer below full credit, also say which error of the catalogue it shows (its key), only if the answer clearly states that very wrong idea. Never pick the closest error by default: if none matches exactly, or the answer is empty, vague, off-topic or merely incomplete, use "".`,
    content: [
      {
        type: "text",
        text: `Question: ${prompt}\nExpected: ${rubric.expected}\nFull credit: ${rubric.full_credit}\nPartial credit: ${rubric.partial_credit}\n\nError catalogue:\n${catalogue.map((e) => `- ${e.key}: ${e.label}`).join("\n") || "(none: always use \"\")"}\n\nAnswers:\n${answers.map((a) => `- id=${a.id}: ${JSON.stringify(a.text.slice(0, 1500))}`).join("\n")}`,
      },
    ],
    schema: gradeSchema,
    maxTokens: 4000,
  });
  usage.push(u);
  return data.grades.map((g) => ({ id: g.id, grade: { score: Number(g.score), error_key: g.error_key } }));
}

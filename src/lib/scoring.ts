import "server-only";
import { teacherDict } from "@/lib/i18n/teacher";
import { z } from "zod";
import { generateObject, type Usage } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { MODELS } from "@/lib/ai/models";
import { createAdminClient } from "@/lib/supabase/admin";
import { auditItems } from "@/lib/item-audit";
import { errorIndex, rankKeys, type CatalogueError } from "@/lib/errors";
import type { Enums, Json, TablesInsert } from "@/lib/supabase/database.types";

type Admin = ReturnType<typeof createAdminClient>;
type Tier = Enums<"tier">;
type Rubric = { expected: string; full_credit: string; partial_credit: string };

/** Minimum respondents before item analysis may exclude an item. */
export const ITEM_ANALYSIS_MIN_N = 15;

export type FinalizeSummary = {
  graded_short_answers: number;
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
  for (const item of items.filter((i) => i.type === "short")) {
    const toGrade = responses.filter((r) => r.item_id === item.id && r.graded_by !== "model");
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
      const grades = await gradeShortAnswers(
        item.prompt,
        item.rubric as Rubric,
        catalogue,
        filled.map((r) => ({ id: r.student_id, text: (r.answer as { text: string }).text })),
        usage,
      );
      for (const r of filled) {
        const g = grades.get(r.student_id);
        r.score = g?.score ?? 0;
        r.graded_by = "model";
        r.error_key = g && g.score < 1 && g.error_key && errorsIdx.isKnown(g.error_key) ? g.error_key : null;
      }
      graded += filled.length;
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
  const scoreOf = new Map<string, number>(); // `${item}|${student}`
  for (const r of responses) scoreOf.set(`${r.item_id}|${r.student_id}`, Number(r.score ?? 0));
  const score = (itemId: string, studentId: string) => scoreOf.get(`${itemId}|${studentId}`) ?? 0;

  // ---- 3. item analysis on today's items (spaced review is reported, not tiered)
  const todays = items.filter((i) => !i.is_spaced_review);
  const excluded: FinalizeSummary["excluded_items"] = [];
  if (participants.length >= ITEM_ANALYSIS_MIN_N) {
    const verdicts = todays
      .filter((i) => !i.excluded)
      .map((item) => ({ item, ...discrimination(item.id, todays.filter((i) => !i.excluded).map((i) => i.id), participants, score) }))
      .filter((v) => v.d < 0 || (v.d < 0.1 && v.p < 0.3))
      .sort((a, b) => a.d - b.d);
    const maxExcluded = Math.floor(todays.length / 3);
    for (const v of verdicts) {
      if (excluded.length >= maxExcluded) break;
      // Keep at least one item per objective.
      const remaining = todays.filter(
        (i) => i.objective_key === v.item.objective_key && !i.excluded && !excluded.some((e) => e.position === i.position),
      );
      if (remaining.length <= 1) continue;
      const reason =
        v.d < 0
          ? tAi.ambiguous(v.d.toFixed(2))
          : tAi.tooHard(Math.round(v.p * 100));
      v.item.excluded = true;
      v.item.exclusion_reason = reason;
      excluded.push({ position: v.item.position, reason });
      await admin.from("items").update({ excluded: true, exclusion_reason: reason }).eq("id", v.item.id);
      await admin.from("flags").insert({ teacher_id: course.teacher_id, kind: "bad_item", session_id: sessionId, item_id: v.item.id, note: reason });
    }
  }

  // ---- 3b. a wrong option chosen more often than the key: maybe a wrong key.
  // Flagged for the teacher (« À suivre »), never changed automatically.
  const { data: known } = await admin.from("flags").select("item_id").eq("kind", "bad_item").eq("session_id", sessionId);
  for (const a of auditItems(todays.filter((i) => i.type === "mcq" && !i.excluded), responses)) {
    if (!a.flags.includes("key") || (known ?? []).some((k) => k.item_id === a.item_id)) continue;
    const top = a.options.filter((o) => !o.correct).sort((x, y) => y.count - x.count)[0];
    await admin.from("flags").insert({
      teacher_id: course.teacher_id,
      kind: "bad_item",
      session_id: sessionId,
      item_id: a.item_id,
      note: tAi.keySuspect(a.position, top.text, Math.round((top.count / a.n) * 100)),
    });
  }

  // ---- 4. errors behind each wrong answer (catalogue keys)
  const scored = todays.filter((i) => !i.excluded);
  const errorsOf = (studentId: string, its: typeof scored) => {
    const counts = new Map<string, number>();
    for (const item of its) {
      const r = responses.find((x) => x.item_id === item.id && x.student_id === studentId);
      if (!r) continue;
      let key: string | null = null;
      if (item.type === "mcq") {
        const choice = (r.answer as { choice?: number }).choice;
        if (choice !== undefined && choice !== item.correct_option) key = errorsIdx.keyOf(item, choice);
      } else if (Number(r.score ?? 0) < 1) {
        key = r.error_key ?? null;
      }
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const classCounts = new Map<string, number>();
  for (const sid of participants) {
    for (const [k, n] of errorsOf(sid, scored)) classCounts.set(k, (classCounts.get(k) ?? 0) + n);
  }
  const tierFor = (pct: number): Tier =>
    pct >= course.passed_threshold ? "passed" : pct >= course.fragile_threshold ? "fragile" : "not_understood";

  // ---- 5. the level: whole quiz (2 items per objective are too few to classify a student)
  const results: TablesInsert<"quiz_results">[] = participants.map((studentId) => {
    const correct = scored.reduce((sum, i) => sum + score(i.id, studentId), 0);
    const pct = scored.length ? (correct / scored.length) * 100 : 0;
    return {
      session_id: sessionId,
      student_id: studentId,
      score_pct: Math.round(pct * 100) / 100,
      correct,
      total: scored.length,
      tier: tierFor(pct),
      errors: rankKeys(errorsOf(studentId, scored), classCounts),
    };
  });
  if (results.length) {
    // tier_override is not in the payload, so a teacher's override survives a re-run.
    const { error: qrErr } = await admin.from("quiz_results").upsert(results, { onConflict: "session_id,student_id" });
    if (qrErr) throw new Error(qrErr.message);
  }

  // ---- 6. per objective: for the class report only (not used to classify students)
  const objectiveKeys = [...new Set(scored.map((i) => i.objective_key))];
  const rows: TablesInsert<"objective_scores">[] = [];
  for (const studentId of participants) {
    for (const key of objectiveKeys) {
      const objItems = scored.filter((i) => i.objective_key === key);
      const pct = (objItems.reduce((s, i) => s + score(i.id, studentId), 0) / objItems.length) * 100;
      rows.push({
        session_id: sessionId,
        student_id: studentId,
        objective_key: key,
        score_pct: Math.round(pct * 100) / 100,
        tier: tierFor(pct),
        misconception_group: rankKeys(errorsOf(studentId, objItems), classCounts)[0] ?? null,
      });
    }
  }
  if (rows.length) {
    const { error: osErr } = await admin.from("objective_scores").upsert(rows, { onConflict: "session_id,student_id,objective_key" });
    if (osErr) throw new Error(osErr.message);
  }

  const summary: FinalizeSummary = {
    graded_short_answers: graded,
    excluded_items: excluded,
    students_scored: participants.length,
    cost_usd: Number(estimateCostUsd(usage).toFixed(4)),
  };
  await admin
    .from("sessions")
    .update({ generation: { ...(session.generation as object), finalize: { ...summary, calls: usage } } as Json })
    .eq("id", sessionId);
  return summary;
}

/**
 * Upper–lower discrimination index: share of the top 27 % (by score on the
 * other items) who got the item right, minus the share of the bottom 27 %.
 */
function discrimination(
  itemId: string,
  itemIds: string[],
  students: string[],
  score: (item: string, student: string) => number,
) {
  const others = itemIds.filter((id) => id !== itemId);
  const ranked = students
    .map((s) => ({ s, rest: others.reduce((sum, id) => sum + score(id, s), 0) }))
    .sort((a, b) => b.rest - a.rest);
  const k = Math.max(1, Math.round(students.length * 0.27));
  const mean = (group: typeof ranked) => group.reduce((sum, g) => sum + score(itemId, g.s), 0) / group.length;
  return {
    d: mean(ranked.slice(0, k)) - mean(ranked.slice(-k)),
    p: students.reduce((sum, s) => sum + score(itemId, s), 0) / students.length,
  };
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
  // Answers are keyed by pseudonymous student ids; no names reach the model.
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
  return new Map(data.grades.map((g) => [g.id, { score: Number(g.score), error_key: g.error_key }]));
}

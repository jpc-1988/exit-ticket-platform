import "server-only";
import { z } from "zod";
import { generateObject, type Usage } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { MODELS } from "@/lib/ai/models";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Enums, Json, TablesInsert } from "@/lib/supabase/database.types";

type Admin = ReturnType<typeof createAdminClient>;
type Tier = Enums<"tier">;
type Rubric = { expected: string; full_credit: string; partial_credit: string };
type Misconception = { option: number; misconception: string };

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
 * 4. per-objective scores, tiers and misconception groups (deterministic code).
 * Absent students and students who never joined get no scores at all.
 */
export async function finalizeSession(admin: Admin, sessionId: string): Promise<FinalizeSummary> {
  const { data: session, error } = await admin
    .from("sessions")
    .select("id, generation, section:sections(passed_threshold, fragile_threshold, course:courses(teacher_id)), items(*), submissions(student_id)")
    .eq("id", sessionId)
    .single();
  if (error || !session?.section?.course) throw new Error("Quiz introuvable.");
  // Thresholds are the class's at scoring time (the teacher may adjust and re-run).
  const course = {
    teacher_id: session.section.course.teacher_id,
    passed_threshold: session.section.passed_threshold,
    fragile_threshold: session.section.fragile_threshold,
  };

  const participants = session.submissions.map((s) => s.student_id);
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const usage: Usage[] = [];

  const { data: responseRows } = await admin
    .from("responses")
    .select("item_id, student_id, answer, score, graded_by")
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
    }
    if (filled.length) {
      const scores = await gradeShortAnswers(item.prompt, item.rubric as Rubric, filled.map((r) => ({ id: r.student_id, text: (r.answer as { text: string }).text })), usage);
      for (const r of filled) {
        r.score = scores.get(r.student_id) ?? 0;
        r.graded_by = "model";
      }
      graded += filled.length;
    }
    const updates = [...empty, ...filled];
    if (updates.length) {
      const { error: upErr } = await admin.from("responses").upsert(
        updates.map((r) => ({ item_id: r.item_id, student_id: r.student_id, answer: r.answer, score: r.score, graded_by: r.graded_by })),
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
          ? `Les élèves les plus à l'aise ont moins bien réussi que les autres (discrimination ${v.d.toFixed(2)}) : question probablement ambiguë.`
          : `Presque personne n'a réussi, y compris les élèves les plus à l'aise (réussite ${Math.round(v.p * 100)} %) : question probablement mal posée ou non traitée.`;
      v.item.excluded = true;
      v.item.exclusion_reason = reason;
      excluded.push({ position: v.item.position, reason });
      await admin.from("items").update({ excluded: true, exclusion_reason: reason }).eq("id", v.item.id);
      await admin.from("flags").insert({ teacher_id: course.teacher_id, kind: "bad_item", session_id: sessionId, item_id: v.item.id, note: reason });
    }
  }

  // ---- 4. objective scores and tiers
  const scored = todays.filter((i) => !i.excluded);
  const objectiveKeys = [...new Set(scored.map((i) => i.objective_key))];
  const rows: TablesInsert<"objective_scores">[] = [];
  for (const studentId of participants) {
    for (const key of objectiveKeys) {
      const objItems = scored.filter((i) => i.objective_key === key);
      const pct = (objItems.reduce((s, i) => s + score(i.id, studentId), 0) / objItems.length) * 100;
      const tier: Tier = pct >= course.passed_threshold ? "passed" : pct >= course.fragile_threshold ? "fragile" : "not_understood";
      rows.push({
        session_id: sessionId,
        student_id: studentId,
        objective_key: key,
        score_pct: Math.round(pct * 100) / 100,
        tier,
        misconception_group: tier === "passed" ? null : dominantMisconception(objItems, studentId, responses),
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

/** The misconception behind most of this student's wrong MCQ choices on this objective. */
function dominantMisconception(
  items: { id: string; type: string; correct_option: number | null; misconceptions: Json }[],
  studentId: string,
  responses: { item_id: string; student_id: string; answer: Json }[],
) {
  const counts = new Map<string, number>();
  for (const item of items.filter((i) => i.type === "mcq")) {
    const r = responses.find((x) => x.item_id === item.id && x.student_id === studentId);
    const choice = (r?.answer as { choice?: number } | undefined)?.choice;
    if (choice === undefined || choice === item.correct_option) continue;
    const m = ((item.misconceptions as Misconception[] | null) ?? []).find((x) => x.option === choice)?.misconception;
    if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : "général";
}

const gradeSchema = z.object({
  grades: z.array(
    z.object({
      id: z.string(),
      score: z.enum(["0", "0.5", "1"]).describe('"1" full credit, "0.5" partial credit, "0" no credit.'),
    }),
  ),
});

async function gradeShortAnswers(
  prompt: string,
  rubric: Rubric,
  answers: { id: string; text: string }[],
  usage: Usage[],
) {
  // Answers are keyed by pseudonymous student ids; no names reach the model.
  const { data, usage: u } = await generateObject({
    model: MODELS.fast,
    system: `You grade short answers written by middle-school students (in their working language) against a rubric. Be fair and consistent: judge understanding, not spelling or style. Give "1" for full credit, "0.5" for partial credit, "0" otherwise, exactly as the rubric defines. Grade every answer, using its id.`,
    content: [
      {
        type: "text",
        text: `Question: ${prompt}\nExpected: ${rubric.expected}\nFull credit: ${rubric.full_credit}\nPartial credit: ${rubric.partial_credit}\n\nAnswers:\n${answers.map((a) => `- id=${a.id}: ${JSON.stringify(a.text.slice(0, 1500))}`).join("\n")}`,
      },
    ],
    schema: gradeSchema,
    maxTokens: 4000,
  });
  usage.push(u);
  return new Map(data.grades.map((g) => [g.id, Number(g.score)]));
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ExerciseContent } from "@/lib/ai/exercises";
import { generateObject } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { MODELS } from "@/lib/ai/models";
import { errorIndex } from "@/lib/errors";
import { languageForPrompt } from "@/lib/i18n/languages";
import type { Database, Json } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
type StepAnswer = { choice?: number; text?: string; order?: number[]; checked?: boolean };

export type QuizLine = {
  position: number;
  objective_key: string;
  type: "mcq" | "short";
  prompt: string;
  options: string[];
  correct_option: number | null;
  expected: string | null;
  choice: number | null;
  text: string | null;
  score: number;
  error: string | null;
};

export type StepLine = {
  type: string;
  prompt: string;
  options: string[];
  correct_option: number | null;
  choice: number | null;
  text: string | null;
  model_answer: string | null;
  /** order: items in the student's order, and whether it was right. */
  order: string[] | null;
  orderRight: boolean | null;
  done: boolean;
};

export type RecheckLine = { prompt: string; options: string[]; correct_option: number; choice: number | null };

export type RoundEvidence = {
  round: number;
  title: string;
  steps: StepLine[];
  recheck: { questions: RecheckLine[]; passed: boolean | null; score_pct: number | null } | null;
};

export type FollowUpEvidence = {
  language: string;
  score: { correct: number; total: number; pct: number } | null;
  quiz: QuizLine[];
  assignment: { id: string; status: string; optional: boolean; round: number } | null;
  rounds: RoundEvidence[];
};

/**
 * Everything one student did for one quiz: quiz answers, practice steps and
 * re-checks of their mandatory set. Works with the teacher's client (RLS) or
 * the admin client.
 */
export async function loadEvidence(db: Client, sessionId: string, studentId: string): Promise<FollowUpEvidence | null> {
  const { data: session } = await db.from("sessions").select("id, settings, errors, items(*)").eq("id", sessionId).maybeSingle();
  if (!session) return null;
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const idx = errorIndex(session.errors, items);

  const [{ data: responses }, { data: result }, { data: assignments }] = await Promise.all([
    db.from("responses").select("item_id, answer, score, error_key").eq("student_id", studentId).in("item_id", items.map((i) => i.id)),
    db.from("quiz_results").select("correct, total, score_pct").eq("session_id", sessionId).eq("student_id", studentId).maybeSingle(),
    db
      .from("assignments")
      .select("id, status, optional, round, answers, set:exercise_sets!inner(session_id, content), rechecks(round, items, answers, passed, score_pct)")
      .eq("student_id", studentId)
      .eq("set.session_id", sessionId),
  ]);

  const quiz: QuizLine[] = items.map((it) => {
    const r = responses?.find((x) => x.item_id === it.id);
    const ans = (r?.answer ?? {}) as { choice?: number; text?: string };
    const choice = typeof ans.choice === "number" ? ans.choice : null;
    const key = it.type === "mcq" ? (choice !== null && choice !== it.correct_option ? idx.keyOf(it, choice) : null) : (r?.error_key ?? null);
    return {
      position: it.position,
      objective_key: it.objective_key,
      type: it.type,
      prompt: it.prompt,
      options: (it.options as string[] | null) ?? [],
      correct_option: it.correct_option,
      expected: (it.rubric as { expected?: string } | null)?.expected ?? null,
      choice,
      text: ans.text ?? null,
      score: Number(r?.score ?? 0),
      error: key ? idx.label(key) : null,
    };
  });

  // The mandatory assignment if any (a student has at most one set per quiz).
  const a = (assignments ?? []).sort((x, y) => Number(x.optional) - Number(y.optional))[0];
  const rounds: RoundEvidence[] = [];
  if (a) {
    const content = a.set!.content as unknown as ExerciseContent;
    const saved = (a.answers ?? {}) as Record<string, StepAnswer[]>;
    const last = a.optional ? 1 : a.round;
    for (let n = 1; n <= last; n++) {
      const round = content.rounds[n - 1];
      if (!round) continue;
      const answers = saved[`round${n}`] ?? [];
      const rc = a.rechecks.find((x) => x.round === n);
      rounds.push({
        round: n,
        title: round.title,
        steps: round.steps.map((s, i) => {
          const ans = answers[i] ?? {};
          const order = s.type === "order" && ans.order ? ans.order.map((k) => s.items?.[k] ?? "") : null;
          return {
            type: s.type,
            prompt: s.prompt,
            options: s.options ?? [],
            correct_option: s.correct_option ?? null,
            choice: typeof ans.choice === "number" ? ans.choice : null,
            text: ans.text ?? null,
            model_answer: s.model_answer ?? null,
            order,
            orderRight: s.type === "order" && ans.order ? ans.order.every((v, k) => v === k) : null,
            done: Boolean(ans.checked),
          };
        }),
        recheck: rc
          ? {
              questions: ((rc.items as { prompt: string; options: string[]; correct_option: number }[]) ?? []).map((q, i) => ({
                prompt: q.prompt,
                options: q.options,
                correct_option: q.correct_option,
                choice: ((rc.answers as number[] | null) ?? [])[i] ?? null,
              })),
              passed: rc.passed,
              score_pct: rc.score_pct === null ? null : Number(rc.score_pct),
            }
          : null,
      });
    }
  }

  return {
    language: (session.settings as { language?: string } | null)?.language ?? "fr",
    score: result ? { correct: Number(result.correct), total: result.total, pct: Number(result.score_pct) } : null,
    quiz,
    assignment: a ? { id: a.id, status: a.status, optional: a.optional, round: a.round } : null,
    rounds,
  };
}

const summarySchema = z.object({
  summary: z.string().describe("2–4 sentences in the teacher's language for the teacher: what this student still does not understand, across the quiz and both rounds of practice. Concrete, based only on the answers given."),
  persistent: z.string().describe("In one sentence in the teacher's language: the wrong idea that keeps coming back, or what is missing if no single idea stands out."),
  questions: z.array(z.string()).describe("2–3 short questions the teacher can ask the student face to face to find where the reasoning breaks, in the students' working language."),
});

export type FollowUpSummary = z.infer<typeof summarySchema> & { cost_usd: number };

/** Plain text of the evidence for the model: no name, no id. */
function evidenceText(e: FollowUpEvidence) {
  const mcq = (options: string[], choice: number | null, correct: number | null) =>
    `   Réponse de l'élève : ${choice === null ? "(pas de réponse)" : `« ${options[choice] ?? "?"} »`}${choice === correct ? " (juste)" : ` (faux ; attendu : « ${correct === null ? "?" : options[correct]} »)`}`;
  const lines: string[] = [`QUIZ (${e.score ? `${e.score.correct}/${e.score.total}` : "?"})`];
  for (const q of e.quiz) {
    lines.push(`Q${q.position}. ${q.prompt}`);
    if (q.type === "mcq") lines.push(mcq(q.options, q.choice, q.correct_option));
    else lines.push(`   Réponse de l'élève : « ${q.text?.trim() || "(vide)"} » (note ${q.score}/1 ; attendu : ${q.expected ?? "?"})`);
    if (q.error) lines.push(`   Erreur repérée : ${q.error}`);
  }
  for (const r of e.rounds) {
    lines.push("", `EXERCICE, TOUR ${r.round} : ${r.title}`);
    r.steps.forEach((s, i) => {
      if (s.type === "explain") return;
      lines.push(`Étape ${i + 1}. ${s.prompt}`);
      if (s.type === "mcq") lines.push(mcq(s.options, s.choice, s.correct_option));
      else if (s.type === "short") lines.push(`   Réponse de l'élève : « ${s.text?.trim() || "(vide)"} » (modèle : ${s.model_answer ?? "?"})`);
      else if (s.type === "order") lines.push(`   Ordre ${s.orderRight ? "juste" : "faux"} : ${s.order?.join(" → ") ?? "(pas fait)"}`);
    });
    if (r.recheck) {
      lines.push(`Vérification du tour ${r.round} : ${r.recheck.passed ? "réussie" : "échouée"}`);
      r.recheck.questions.forEach((q, i) => {
        lines.push(`V${i + 1}. ${q.prompt}`, mcq(q.options, q.choice, q.correct_option));
      });
    }
  }
  return lines.join("\n");
}

/**
 * Write the teacher-facing summary of a "two failed re-checks" flag and store
 * it on the flag. The model sees the answers only, never the student's name.
 */
export async function summarizeFollowUp(admin: Client, flagId: string, teacherLanguage?: string): Promise<FollowUpSummary | null> {
  const { data: flag } = await admin.from("flags").select("id, session_id, student_id").eq("id", flagId).maybeSingle();
  if (!flag?.session_id || !flag.student_id) return null;
  const evidence = await loadEvidence(admin, flag.session_id, flag.student_id);
  if (!evidence) return null;
  const { data: session } = await admin.from("sessions").select("settings").eq("id", flag.session_id).maybeSingle();
  const tl = teacherLanguage ?? (session?.settings as { teacher_language?: string } | null)?.teacher_language ?? "fr";
  const { data, usage } = await generateObject({
    model: MODELS.fast,
    system: `You help a middle-school Humanities teacher prepare a short one-to-one talk with a student who failed a quiz and then two rounds of targeted practice. You get the student's answers (no name). Be factual and kind: say what the answers show, not what the student "is". You do not know the student's gender: refer to them as "the student" (or the equivalent in the language you write in), never with a gendered pronoun: in French repeat « l'élève » (never « il » or « elle »), in Spanish « el alumno o la alumna » or rephrase. Never invent answers that are not in the evidence. Questions for the student are in ${languageForPrompt(evidence.language)}; everything else in ${languageForPrompt(tl)}.`,
    content: [{ type: "text", text: evidenceText(evidence) }],
    schema: summarySchema,
    // 1 500 truncated a summary in the 8A stress test, which left « Résumé en préparation » for good.
    maxTokens: 3_000,
  });
  const summary: FollowUpSummary = { ...data, questions: data.questions.slice(0, 3), cost_usd: Number(estimateCostUsd([usage]).toFixed(4)) };
  await admin.from("flags").update({ details: summary as unknown as Json }).eq("id", flagId);
  return summary;
}

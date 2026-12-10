import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { generateObject } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { briefCostUsd } from "@/lib/ai/budget";
import { MODELS } from "@/lib/ai/models";
import { errorIndex } from "@/lib/errors";
import { languageForPrompt } from "@/lib/i18n/languages";
import { meaningfulText } from "@/lib/materials/text";
import type { Database, Json } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
export type BriefStage = "quiz" | "exercises";

const briefSchema = z.object({
  reprendre: z
    .array(
      z.object({
        point: z.string().describe("What to re-teach, in a few words (teacher's language)."),
        why: z.string().describe("Why students get it wrong, with the figures given (teacher's language, 1–2 sentences)."),
        slides: z.array(z.number().int()).describe("Slide numbers to go back to."),
        activity: z.string().describe("A 5-minute opening activity for the next class, concrete, using those slides (teacher's language; any question put to students in their working language)."),
        student_prompt: z
          .string()
          .describe("What to project for the students during that activity: the question or task itself, addressed to them, in their working language, one or two short sentences. No teacher instructions, no answer."),
      }),
    )
    .describe("1 or 2 points, most important first. Only what is frequent and not fixed by the practice."),
  acquis: z
    .string()
    .describe(
      "One short sentence in the teacher's language naming only what is solidly acquired (objectives at 80 % or more measured by at least 2 questions, errors made by almost no one), so the teacher can skip it. An objective measured by a single question is never « solid »: say it is probably acquired (single question) if it is at 80 % or more. If nothing is, say that nothing is solid yet. No advice here: advice goes in reprendre.",
    ),
  nothing_acquired: z
    .boolean()
    .optional()
    .describe("true when acquis says that nothing is solid yet; false or left out when it names something acquired."),
});

export type Brief = z.infer<typeof briefSchema> & {
  stage: BriefStage;
  written_at: string;
  cost_usd: number;
  /** Every brief written for this quiz so far, this one included (a rewrite replaces the text, not the cost). */
  cost_total_usd?: number;
};

/** Minutes a claim on writing a brief holds, so two page loads do not both write it. */
const CLAIM_MINUTES = 3;

/**
 * Which brief this closed quiz should have now: from the quiz at close,
 * from quiz + exercises once their due date has passed. null = up to date.
 */
export function briefDue(
  s: { status: string; due_at: string | null; brief_stage: string | null; brief_claimed_at: string | null; exercises_status?: string | null; archive_stats?: unknown },
  nowMs: number,
): BriefStage | null {
  if (s.status !== "closed") return null;
  // Year closed: the students and their answers are gone, there is nothing to write from.
  if (s.archive_stats) return null;
  if (s.brief_claimed_at && Date.parse(s.brief_claimed_at) > nowMs - CLAIM_MINUTES * 60_000) return null;
  const want: BriefStage = s.due_at && Date.parse(s.due_at) < nowMs ? "exercises" : "quiz";
  if (s.brief_stage === want || s.brief_stage === "exercises") return null;
  return want;
}

/**
 * Write the brief for the next class. Aggregates only (no names): results,
 * frequent errors and examples, per-objective rates, review results and,
 * at the "exercises" stage, what the practice fixed. Slide text grounds the
 * suggested activity.
 */
export async function writeBrief(admin: Client, sessionId: string, stage: BriefStage, { force = false, teacherLanguage }: { force?: boolean; teacherLanguage?: string } = {}) {
  const claimedAt = new Date().toISOString();
  const cutoff = new Date(Date.now() - CLAIM_MINUTES * 60_000).toISOString();
  let claim = admin.from("sessions").update({ brief_claimed_at: claimedAt }).eq("id", sessionId);
  if (!force) {
    claim = claim.or(`brief_claimed_at.is.null,brief_claimed_at.lt.${cutoff}`);
    // Not if this stage was written meanwhile: a page that computed "due" before another
    // request finished writing (the claim is released at the end) would write it twice.
    claim = claim.or(`brief_stage.is.null,brief_stage.neq.${stage}`);
    if (stage === "quiz") claim = claim.or("brief_stage.is.null,brief_stage.neq.exercises");
  }
  const { data: claimed } = await claim.select("id");
  if (!claimed?.length) return null;

  try {
    const { data: s } = await admin
      .from("sessions")
      .select(
        "id, unit_id, slide_from, slide_to, settings, objectives, errors, brief, section:sections(course:courses(grade_level)), items(*), quiz_results(score_pct, tier, tier_override, errors), objective_scores(objective_key, score_pct), exercise_sets(group_key, mandatory, misconceptions, assignments(status, optional, rechecks(round, passed)))",
      )
      .eq("id", sessionId)
      .single();
    if (!s) throw new Error("Quiz introuvable.");
    const { data: slides } = await admin
      .from("slides")
      .select("number, text, notes")
      .eq("unit_id", s.unit_id)
      .gte("number", s.slide_from)
      .lte("number", s.slide_to)
      .order("number");

    const items = s.items.filter((i) => !i.is_spaced_review);
    const idx = errorIndex(s.errors, items);
    const n = s.quiz_results.length;
    const tier = (t: string) => s.quiz_results.filter((r) => (r.tier_override ?? r.tier) === t).length;
    const avg = n ? s.quiz_results.reduce((x, r) => x + Number(r.score_pct), 0) / n : 0;
    const errCounts = new Map<string, number>();
    for (const r of s.quiz_results) for (const k of new Set(r.errors)) errCounts.set(k, (errCounts.get(k) ?? 0) + 1);
    const objectives = (s.objectives as { key: string; label: string }[] | null) ?? [];
    const objRate = (key: string) => {
      const rows = s.objective_scores.filter((o) => o.objective_key === key);
      return rows.length ? Math.round(rows.reduce((x, r) => x + Number(r.score_pct), 0) / rows.length) : null;
    };
    const errorItems = (key: string) =>
      items
        .filter((i) => i.type === "mcq" && ((i.options as string[] | null) ?? []).some((_, k) => k !== i.correct_option && idx.keyOf(i, k) === key))
        .map((i) => `« ${i.prompt} » (diapos ${i.source_slides.join(", ") || "?"})`);

    const lines: string[] = [
      `Quiz: ${n} students; average ${Math.round(avg)} %; ${tier("passed")} passed (≥80 %), ${tier("fragile")} fragile, ${tier("not_understood")} not understood (mandatory practice).`,
      "",
      "Objectives (class success rate):",
      ...objectives.map((o) => {
        const n = items.filter((i) => i.objective_key === o.key && !i.excluded).length;
        return `- ${o.label}: ${objRate(o.key) ?? "?"} % (${n} question${n > 1 ? "s" : ""})`;
      }),
      "",
      "Most frequent errors (students who made it / questions that revealed it):",
      ...[...errCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k, c]) => `- ${idx.label(k)}: ${c}/${n} students. ${errorItems(k).join(" ; ")}`),
    ];
    const reviewItems = s.items.filter((i) => i.review_of);
    if (reviewItems.length) {
      lines.push("", "Review questions on earlier errors were also asked (results are in the teacher's report).");
    }
    if (stage === "exercises") {
      lines.push("", "Practice (due date passed):");
      for (const set of s.exercise_sets.filter((x) => x.mandatory)) {
        const a = set.assignments.filter((x) => !x.optional);
        if (!a.length) continue;
        const r1 = a.flatMap((x) => x.rechecks.filter((r) => r.round === 1));
        const failedTwice = a.filter((x) => x.rechecks.some((r) => r.round === 2 && r.passed === false)).length;
        const notDone = a.filter((x) => x.status !== "completed").length;
        lines.push(
          `- Target: ${set.misconceptions.join(" ; ") || "various errors"}. ${a.length} students; re-check passed at round 1 by ${r1.filter((r) => r.passed).length}/${r1.length}; failed both rounds: ${failedTwice}; not done: ${notDone}.`,
        );
      }
    }
    const slideText = (slides ?? [])
      .map((sl) => `[Diapo ${sl.number}] ${meaningfulText(sl.text).slice(0, 600)}${sl.notes ? `\nNotes : ${sl.notes.slice(0, 400)}` : ""}`)
      .join("\n\n")
      .slice(0, 14_000);

    const language = (s.settings as { language?: string } | null)?.language ?? "fr";
    const tl = teacherLanguage ?? (s.settings as { teacher_language?: string } | null)?.teacher_language ?? "fr";
    const grade = s.section?.course?.grade_level;
    const { data, usage } = await generateObject({
      model: MODELS.design,
      system: `You advise a middle-school Humanities teacher (${grade ? `grade ${grade}` : "grades 6–8"}) on how to open the next class, from the results of today's exit ticket${stage === "exercises" ? " and of the targeted practice that followed" : ""}. Be concrete and brief. Choose at most 2 points: the frequent errors${stage === "exercises" ? " that the practice did not fix" : ""}, in order of how many students they affect. Each activity takes 5 minutes, uses the lesson's own slides (cite slide numbers from the text given), and makes students reason, not just listen. Do not invent facts beyond the slides. If almost everyone succeeded, say so and suggest a short consolidation instead. Write in ${languageForPrompt(tl)}; questions put to students in ${languageForPrompt(language)}.`,
      content: [{ type: "text", text: `${lines.join("\n")}\n\nSlides of the lesson:\n${slideText}` }],
      schema: briefSchema,
      // Room for a stage-2 brief in French: 2 000 tokens truncated one in the 8A stress test, and a
      // truncated brief is retried (and billed) every few minutes while the teacher loads pages.
      // Only the tokens written are billed, so a higher cap costs nothing in the normal case.
      maxTokens: 4_000,
    });
    const cost = Number(estimateCostUsd([usage]).toFixed(4));
    const brief: Brief = {
      ...data,
      reprendre: data.reprendre.slice(0, 2),
      stage,
      written_at: new Date().toISOString(),
      cost_usd: cost,
      cost_total_usd: Number((briefCostUsd(s.brief) + cost).toFixed(4)),
    };
    await admin.from("sessions").update({ brief: brief as unknown as Json, brief_stage: stage, brief_claimed_at: null }).eq("id", sessionId);
    return brief;
  } catch (e) {
    // The claim is kept: no new attempt for a few minutes (page loads would otherwise retry at once).
    throw e;
  }
}

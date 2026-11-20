import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { languageForPrompt } from "@/lib/i18n/languages";
import type { ReviewCandidate } from "@/lib/review";
import { generateObject, itemBudget, type Usage } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";
import { check, isWellFormed, itemSchema, shuffleOptions, type GeneratedItem } from "./quiz";

export const REVIEW_OBJECTIVE = "rev";

const reviewSchema = z.object({
  items: z.array(
    itemSchema.extend({
      target: z.number().int().describe("0-based index of the targeted error in the list given."),
    }),
  ),
});

export type ReviewItem = GeneratedItem & { target: ReviewCandidate; checker_passed: boolean; checker_note?: string };

/**
 * Targeted spaced review: new multiple-choice questions that re-test wrong
 * ideas the class showed in its earlier quizzes. Grounded in those quizzes'
 * own questions (which were grounded in their slides), checked like any item.
 */
export async function generateReviewItems(
  ctx: LessonContext,
  targets: ReviewCandidate[],
  count: number,
  language: string,
  /** Slide text of the earlier lesson(s): the ground for new examples. */
  lessonText: string,
  call: { model?: string; timeoutMs?: number; maxRetries?: number } = {},
): Promise<{ items: ReviewItem[]; usage: Usage[]; problems: string[] }> {
  const usage: Usage[] = [];
  const lang = languageForPrompt(language);
  const grade = ctx.gradeLevel ? `grade ${ctx.gradeLevel}` : "middle school";
  const material = targets
    .map(
      (t, i) =>
        `${i}. Wrong idea (French, for the teacher): ${t.label}\n   ${t.count} student(s) held it.\n${t.evidence
          .map((e) => `   Earlier question: ${e.prompt}\n   Right answer: ${e.correct}\n   Wrong answer chosen: ${e.wrong}`)
          .join("\n")}`,
    )
    .join("\n\n");
  const system = `You write spaced-review questions for ${grade} Humanities students, in ${lang}. A few days ago the class held some wrong ideas, revealed by an earlier exit ticket. Write NEW multiple-choice questions that check whether each wrong idea is still there: same idea, different wording and a different example from the same lesson, never the earlier question reworded. One and only one defensible answer; 4 options of similar length and detail (the right one never the longest); the wrong options include the targeted wrong idea, stated plausibly. Ground everything in the earlier questions and in the earlier lesson's slides given: no outside facts. Fill "misconceptions" for each wrong option (French) with error_key "". objective_key = "${REVIEW_OBJECTIVE}", type = "mcq", is_spaced_review = true, source_slides = []. Explanation: 1–2 kind sentences in ${lang}.`;
  const { data, usage: u } = await generateObject({
    model: call.model ?? MODELS.design,
    timeoutMs: call.timeoutMs,
    maxRetries: call.maxRetries,
    system,
    content: [
      {
        type: "text",
        text: `Earlier lesson (slides):\n${lessonText || "(no slide text)"}\n\nErrors to re-test (most important first):\n\n${material}\n\nWrite exactly ${count} question(s), one per error, in order.`,
      },
    ],
    schema: reviewSchema,
    maxTokens: itemBudget(count),
  });
  usage.push(u);

  const keys = new Set([REVIEW_OBJECTIVE]);
  let items = data.items
    .map((it) => ({ ...it, objective_key: REVIEW_OBJECTIVE, type: "mcq" as const, is_spaced_review: true, source_slides: [] }))
    .filter((it) => isWellFormed(it, keys) && targets[it.target])
    .slice(0, count);

  // Checked against the material it was written from.
  const reviewCtx: LessonContext = {
    ...ctx,
    blocks: [
      {
        type: "text",
        text: `The material for these review questions: the earlier lesson's slides and its exit-ticket questions.\n\nSlides:\n${lessonText || "(no slide text)"}\n\nEarlier questions and answers:\n\n${material}`,
      } as Anthropic.Messages.TextBlockParam,
    ],
  };
  const verdicts = await check(reviewCtx, items, usage, language, { timeoutMs: call.timeoutMs, maxRetries: call.maxRetries });
  const problems = verdicts.filter((v) => !v.ok).map((v) => v.problem ?? "refusée par le vérificateur");
  // A review question that fails the check is dropped (no rewrite): review is a bonus, not the measure.
  items = items.filter((_, i) => verdicts[i]?.ok);
  return { items: items.map((it) => ({ ...shuffleOptions(it), target: targets[it.target], checker_passed: true })), usage, problems };
}

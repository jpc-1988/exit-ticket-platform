import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { languageForPrompt } from "@/lib/i18n/languages";
import { generateObject, itemBudget, type Usage } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";

// ---------------------------------------------------------------- schemas

const objectiveSchema = z.object({
  key: z.string().describe('Short key: "o1", "o2", …'),
  label: z.string().describe("The learning objective, in French (for the teacher), from the student's point of view."),
});

export const itemSchema = z.object({
  objective_key: z.string(),
  type: z.enum(["mcq", "short"]),
  prompt: z.string().describe("The question, in the students' language."),
  options: z.array(z.string()).optional().describe("mcq only: exactly 4 options, in the students' language, no letters."),
  correct_option: z.number().int().optional().describe("mcq only: 0-based index of the single correct option."),
  misconceptions: z
    .array(z.object({ option: z.number().int(), misconception: z.string() }))
    .optional()
    .describe("mcq only: for EACH wrong option, the misconception that choosing it reveals (in French, for the teacher)."),
  rubric: z
    .object({
      expected: z.string().describe("What a complete answer says."),
      full_credit: z.string().describe("Criteria for full credit."),
      partial_credit: z.string().describe("Criteria for half credit."),
    })
    .optional()
    .describe("short only."),
  explanation: z.string().describe("1–2 sentences shown to the student after answering: why the right answer is right. Students' language, kind, no judgment."),
  source_slides: z.array(z.number().int()).describe("Slide numbers this item is grounded in."),
  is_spaced_review: z.boolean().describe("true if the item revisits an earlier lesson instead of today's slides."),
});

const quizSchema = z.object({
  objectives: z.array(objectiveSchema),
  items: z.array(itemSchema),
});

export type GeneratedItem = z.infer<typeof itemSchema>;
export type GeneratedQuiz = z.infer<typeof quizSchema>;

const verdictSchema = z.object({
  verdicts: z.array(
    z.object({
      index: z.number().int().describe("0-based index of the item in the list."),
      ok: z.boolean(),
      problem: z.string().optional().describe("If not ok: the precise problem, in English."),
    }),
  ),
});

// ---------------------------------------------------------------- prompts

export type QuizOptions = {
  itemCount: number;
  shortItems: number;
  difficulty: "accessible" | "standard" | "exigeant";
  /** Language code of the students' working language (see lib/i18n/languages). */
  language: string;
};

const DIFFICULTY: Record<QuizOptions["difficulty"], string> = {
  accessible:
    "ACCESSIBLE: check that the essentials were caught. Mostly recognizing and restating the key ideas, direct questions, simple vocabulary; wrong options are typical misconceptions but clearly distinguishable for a student who followed.",
  standard:
    "STANDARD: check understanding. Explaining causes, meanings and links in their own words, reading a slide's document or map; wrong options are plausible misconceptions.",
  exigeant:
    "DEMANDING: check depth. Comparing, justifying, applying an idea to a new example, reading a source critically; wrong options are subtle but still clearly wrong given the material.",
};

export function generationSystem(
  opts: QuizOptions & { count: number; shortCount: number },
  gradeLevel: number | null,
  hasEarlier: boolean,
) {
  const grade = gradeLevel ? `grade ${gradeLevel} (age ${gradeLevel + 5}–${gradeLevel + 6})` : "middle school";
  const lang = languageForPrompt(opts.language);
  const mcqCount = opts.count - opts.shortCount;
  return `You write end-of-class exit tickets for a Humanities teacher at an international school. Students are in ${grade}. The students work in ${lang}; the slides and notes may be in another language.

You receive the slides covered today (as PDF pages: read the images, maps, documents and charts too), their text, the teacher's speaker notes, video transcripts, and sometimes a note about how today's class actually went.

Goal: find out what each student understood of TODAY's lesson, objective by objective, so the right students get targeted practice. This is formative and ungraded.

Difficulty requested — ${DIFFICULTY[opts.difficulty]}

Produce:
1. 2–4 learning objectives for today's lesson. Infer them from the slides and, above all, from the teacher's notes, which reveal the real intent ("objectif réel : …"). Objectives are about understanding (causes, meaning, comparison, change over time, reading a source), not about trivia.
2. Exactly ${opts.count} items, spread across the objectives (at least 2 per objective when possible):
   - exactly ${mcqCount} multiple choice ("mcq") and exactly ${opts.shortCount} short-answer ("short", 1–2 sentence answers);
   ${hasEarlier ? "- 1 item (at most 2) of spaced review on earlier slides of the unit, marked is_spaced_review = true;" : "- no spaced review (this is the first lesson of the unit);"}
   - items test understanding, not memorized wording or dates for their own sake;
   - every item is answerable from today's content alone (or earlier slides for spaced review). If the teacher's note says something was not covered, do not ask about it;
   - never ask about a video that has no transcript, nor about classroom logistics found in the notes (timing, materials, instructions to the teacher).

Multiple choice rules:
- exactly 4 options, one and only one defensible correct answer;
- each wrong option is a plausible misconception a ${grade} student might really hold, not a joke; record it in "misconceptions" for every wrong option;
- options of similar length and form; no "all/none of the above"; no negative questions;
- do not reuse the exact wording of a slide as the correct option.

Short-answer rules: the rubric says what full credit and half credit look like, so another grader would agree.

Languages:
- student-facing text (prompt, options, explanation): clear ${lang} suited to the age group, short sentences. If the slides are in another language, translate the ideas faithfully; keep proper nouns and quoted source titles as is.
- teacher-facing text (objective labels, misconceptions, rubric): French.`;
}

function checkerSystem(language: string) {
  const lang = languageForPrompt(language);
  return `You are a strict reviewer of exit-ticket items for middle-school Humanities. Student-facing text must be in ${lang}.
You receive the lesson material (slides as PDF pages and text) and a numbered list of items with their answer keys.
For EACH item decide ok = true only if ALL of these hold:
1. Grounded: answerable from the provided material (no outside knowledge required beyond common sense).
2. MCQ: exactly one defensible correct answer; the keyed answer is that one; every wrong option is clearly wrong given the material (not arguable).
3. Short answer: the rubric makes grading unambiguous.
4. Clear, correct, age-appropriate ${lang}; no trick wording; no negative question.
5. Not about a video without transcript, nor about classroom logistics.
If not ok, state the precise problem. Be strict on 1 and 2: an arguable distractor is a failure.`;
}

// ---------------------------------------------------------------- pipeline

export type QuizResult = {
  objectives: GeneratedQuiz["objectives"];
  items: (GeneratedItem & { checker_passed: boolean; checker_note?: string })[];
  usage: Usage[];
  dropped: number;
};

/**
 * Generate → check with a second model → regenerate failing items once →
 * re-check → drop what still fails (keeping at least `minItems`).
 */
export async function generateQuiz(ctx: LessonContext, opts: QuizOptions): Promise<QuizResult> {
  const hasEarlier = ctx.from > 1;
  const usage: Usage[] = [];
  const itemCount = opts.itemCount;
  const shortCount = Math.min(opts.shortItems, itemCount);

  const first = await generateObject({
    model: MODELS.design,
    system: generationSystem({ ...opts, count: itemCount, shortCount }, ctx.gradeLevel, hasEarlier),
    content: [...ctx.blocks, { type: "text", text: `Write the exit ticket now: ${itemCount} items (${itemCount - shortCount} mcq, ${shortCount} short).` }],
    schema: quizSchema,
    maxTokens: itemBudget(itemCount),
    toolName: "save_exit_ticket",
    toolDescription: "Save the objectives and items of the exit ticket.",
  });
  usage.push(first.usage);

  const objectives = first.data.objectives;
  const keys = new Set(objectives.map((o) => o.key));
  let items = first.data.items.filter((it) => isWellFormed(it, keys)).slice(0, itemCount);

  // ---- check
  let verdicts = await check(ctx, items, usage, opts.language);
  const failing = verdicts.filter((v) => !v.ok);

  // ---- regenerate failing items once
  if (failing.length) {
    const replacement = await generateObject({
      model: MODELS.design,
      system: generationSystem(
        { ...opts, count: failing.length, shortCount: failing.filter((v) => items[v.index]?.type === "short").length },
        ctx.gradeLevel,
        hasEarlier,
      ),
      content: [
        ...ctx.blocks,
        {
          type: "text",
          text: `A reviewer rejected some items of today's exit ticket. Objectives (keep these keys): ${JSON.stringify(objectives)}.
Rejected items and reasons:
${failing.map((v) => `- ${JSON.stringify(items[v.index])}\n  Problem: ${v.problem ?? "unspecified"}`).join("\n")}
Write ${failing.length} replacement item(s), one per rejected item, same objective and type, fixing the problem. Return the same objectives unchanged.`,
        },
      ],
      schema: quizSchema,
      maxTokens: itemBudget(failing.length),
      toolName: "save_exit_ticket",
      toolDescription: "Save the objectives and the replacement items.",
    });
    usage.push(replacement.usage);
    const fresh = replacement.data.items.filter((it) => isWellFormed(it, keys));
    const failingIdx = failing.map((v) => v.index);
    items = items.map((it, i) => {
      const k = failingIdx.indexOf(i);
      return k >= 0 && fresh[k] ? fresh[k] : it;
    });
    verdicts = await check(ctx, items, usage, opts.language);
  }

  // ---- drop what still fails, but keep a usable quiz
  const minItems = Math.min(4, items.length);
  const result: QuizResult["items"] = [];
  let dropped = 0;
  const stillFailing = new Set(verdicts.filter((v) => !v.ok).map((v) => v.index));
  const passCount = items.length - stillFailing.size;
  items.forEach((it, i) => {
    const v = verdicts.find((x) => x.index === i);
    const ok = v?.ok ?? false;
    if (!ok && passCount >= minItems) {
      dropped++;
      return;
    }
    result.push({ ...shuffleOptions(it), checker_passed: ok, checker_note: ok ? undefined : v?.problem });
  });

  return { objectives, items: result, usage, dropped };
}

export async function check(ctx: LessonContext, items: GeneratedItem[], usage: Usage[], language: string) {
  const listing = items
    .map((it, i) =>
      [
        `### Item ${i} (${it.type}, objective ${it.objective_key}, slides ${it.source_slides.join(", ")})`,
        it.prompt,
        ...(it.options ?? []).map((o, j) => `  ${j}${j === it.correct_option ? " (KEY)" : ""}. ${o}`),
        it.rubric ? `Rubric: ${JSON.stringify(it.rubric)}` : "",
      ].join("\n"),
    )
    .join("\n\n");
  const { data, usage: u } = await generateObject({
    model: MODELS.fast,
    system: checkerSystem(language),
    content: [...ctx.blocks, { type: "text", text: `Items to review:\n\n${listing}` }],
    schema: verdictSchema,
    toolName: "save_verdicts",
    toolDescription: "Save one verdict per item.",
    maxTokens: Math.min(12_000, 1_000 + 300 * items.length),
  });
  usage.push(u);
  // Any item the checker skipped counts as not verified.
  return items.map((_, i) => data.verdicts.find((v) => v.index === i) ?? { index: i, ok: false, problem: "Not reviewed." });
}

export function isWellFormed(it: GeneratedItem, objectiveKeys: Set<string>) {
  if (!objectiveKeys.has(it.objective_key) || !it.prompt.trim()) return false;
  if (it.type === "mcq") {
    return (
      it.options?.length === 4 &&
      it.options.every((o) => o.trim()) &&
      typeof it.correct_option === "number" &&
      it.correct_option >= 0 &&
      it.correct_option < 4
    );
  }
  return Boolean(it.rubric?.expected);
}

/** Models favour some answer positions: shuffle options and remap keys. */
export function shuffleOptions(it: GeneratedItem): GeneratedItem {
  if (it.type !== "mcq" || !it.options) return it;
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const newIndex = (old: number) => order.indexOf(old);
  return {
    ...it,
    options: order.map((old) => it.options![old]),
    correct_option: newIndex(it.correct_option!),
    misconceptions: (it.misconceptions ?? [])
      .filter((m) => m.option >= 0 && m.option < 4 && m.option !== it.correct_option)
      .map((m) => ({ option: newIndex(m.option), misconception: m.misconception })),
  };
}

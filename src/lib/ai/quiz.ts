import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { languageForPrompt } from "@/lib/i18n/languages";
import { generateObject, itemBudget, TruncatedError, type Usage } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";

// ---------------------------------------------------------------- schemas

const errorSchema = z.object({
  key: z.string().describe('Short key: "e1", "e2", …'),
  label: z.string().describe("The wrong idea, in French, for the teacher: what the student believes and why it is wrong, in one sentence."),
  short: z.string().describe("The same wrong idea in 3–6 French words, for tables (e.g. « Monde déconnecté avant 1492 »)."),
  objective_key: z.string().describe("The objective this error mostly concerns."),
});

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
    .array(
      z.object({
        option: z.number().int(),
        misconception: z.string().describe("What choosing this option reveals, in French, for the teacher."),
        error_key: z.string().describe("Key of the catalogue error this option reflects."),
      }),
    )
    .optional()
    .describe("mcq only: one entry for EACH wrong option."),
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
  errors: z.array(errorSchema),
  items: z.array(itemSchema),
});

export type QuizError = z.infer<typeof errorSchema>;

/** Replacement of rejected items: the items, and only errors added to the catalogue. */
const replacementSchema = z.object({
  items: z.array(itemSchema),
  new_errors: z.array(errorSchema),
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

Goal: find out what each student understood of TODAY's lesson and which wrong ideas they hold, so the right students get practice aimed at their errors. This is formative and ungraded.

Difficulty requested — ${DIFFICULTY[opts.difficulty]}

Produce:
1. 2–4 learning objectives for today's lesson. Infer them from the slides and, above all, from the teacher's notes, which reveal the real intent ("objectif réel : …"). Objectives are about understanding (causes, meaning, comparison, change over time, reading a source), not about trivia.
2. An error catalogue: 3–8 wrong ideas a ${grade} student might really hold about today's lesson, each with a key ("e1", "e2", …), a label (French) and the objective it concerns. These are the errors practice will target, so make them distinct from one another: one wrong idea per entry, never two wordings of the same idea. Cover the wrong ideas behind the short-answer questions too (what a student who misunderstood would write), not only the multiple-choice distractors.
3. Exactly ${opts.count} items, spread across the objectives:
   - exactly ${mcqCount} multiple choice ("mcq") and exactly ${opts.shortCount} short-answer ("short", 1–2 sentence answers);
   ${hasEarlier ? "- 1 item (at most 2) of spaced review on earlier slides of the unit, marked is_spaced_review = true;" : "- no spaced review: every item is about today's slides (review questions, if any, are written separately);"}
   - items test understanding, not memorized wording or dates for their own sake;
   - every item is answerable from today's content alone (or earlier slides for spaced review). If the teacher's note says something was not covered, do not ask about it;
   - never ask about a video that has no transcript, nor about classroom logistics found in the notes (timing, materials, instructions to the teacher);
   - items are independent: no item may give away, hint at or presuppose the answer of another item (read the whole set as a student would, in order).

Multiple choice rules:
- exactly 4 options, one and only one defensible correct answer;
- each wrong option is a plausible misconception a ${grade} student might really hold, not a joke; record it in "misconceptions" for every wrong option, with the error_key of the catalogue error it reflects. Wrong options of different items that express the same wrong idea MUST share the same error_key: that is what lets students with the same error practise together;
- options of similar length and form; no "all/none of the above"; no negative questions;
- do not reuse the exact wording of a slide as the correct option.

Short-answer rules: the rubric says what full credit and half credit look like, so another grader would agree.

Options of a multiple-choice question are similar in length and detail: the right answer must never be the longest or the most precise one (wrong options are just as specific).

Length (keep the whole answer compact): question prompts under 40 words; options under 20 words; each misconception and error label one sentence; rubric fields one or two sentences each; explanations one or two sentences. Never repeat yourself.

Languages:
- student-facing text (prompt, options, explanation): clear ${lang} suited to the age group, short sentences. If the slides are in another language, translate the ideas faithfully; keep proper nouns and quoted source titles as is.
- teacher-facing text (objective labels, error labels, misconceptions, rubric): French.`;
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
6. Independent: its answer is not given away, hinted at or presupposed by the wording of ANY other item in the list (e.g. one question names the right answer of another). When two items conflict this way, fail the later one.
7. Not guessable from form: the key is not noticeably longer or more detailed than the wrong options.
If not ok, state the precise problem in at most two sentences. For an ok item, give no problem. Be strict on 1, 2, 6 and 7: an arguable distractor is a failure.`;
}

// ---------------------------------------------------------------- pipeline

export type QuizResult = {
  objectives: GeneratedQuiz["objectives"];
  errors: QuizError[];
  items: (GeneratedItem & { checker_passed: boolean; checker_note?: string })[];
  usage: Usage[];
  dropped: number;
  /** End of a cut-off first attempt, if the writing had to be retried (diagnosis). */
  retryTail?: string;
};

/**
 * Generate → check with a second model → regenerate failing items once →
 * re-check → drop what still fails (keeping at least `minItems`).
 */
export async function generateQuiz(ctx: LessonContext, opts: QuizOptions): Promise<QuizResult> {
  const track = { step: "", tail: "" };
  try {
    return await generateQuizSteps(ctx, opts, track);
  } catch (e) {
    // Say which step failed, so a recurring failure can be traced.
    if (e instanceof Error && track.step) e.message = `${e.message} (étape : ${track.step})`;
    if (e instanceof TruncatedError && !e.tail) e.tail = track.tail;
    throw e;
  }
}

async function generateQuizSteps(ctx: LessonContext, opts: QuizOptions, track: { step: string; tail: string }): Promise<QuizResult> {
  // Spaced review is a separate, teacher-chosen option (lib/ai/review.ts).
  const hasEarlier = false;
  const usage: Usage[] = [];
  const itemCount = opts.itemCount;
  const shortCount = Math.min(opts.shortItems, itemCount);

  track.step = "rédaction";
  const write = (note = "") =>
    generateObject({
      model: MODELS.design,
      system: generationSystem({ ...opts, count: itemCount, shortCount }, ctx.gradeLevel, hasEarlier),
      content: [...ctx.blocks, { type: "text", text: `Write the exit ticket now: ${itemCount} items (${itemCount - shortCount} mcq, ${shortCount} short).${note}` }],
      schema: quizSchema,
      // A normal answer is ~1,000 tokens per item; a tighter cap makes a runaway fail fast enough
      // to leave time for the retry within the 300 s function limit.
      maxTokens: Math.min(itemBudget(itemCount), 2_500 + 1_300 * itemCount),
      toolName: "save_exit_ticket",
      toolDescription: "Save the objectives and items of the exit ticket.",
    });
  let first: Awaited<ReturnType<typeof write>>;
  try {
    first = await write();
  } catch (e) {
    // A runaway answer: one retry, told to be brief. The cut-off end is kept for diagnosis.
    if (!(e instanceof TruncatedError)) throw e;
    usage.push(e.usage);
    track.tail = e.tail;
    track.step = "rédaction (2e essai)";
    first = await write("\n\nA previous attempt ran far too long and was cut off. Be brief: follow the length rules strictly; at most 6 errors in the catalogue.");
  }
  usage.push(first.usage);

  const objectives = first.data.objectives;
  const keys = new Set(objectives.map((o) => o.key));
  let errors = cleanErrors(first.data.errors, keys);
  let items = first.data.items.filter((it) => isWellFormed(it, keys)).slice(0, itemCount);

  // ---- check
  track.step = "vérification";
  let verdicts = await check(ctx, items, usage, opts.language);
  const failing = verdicts.filter((v) => !v.ok);

  // ---- regenerate failing items once
  if (failing.length) {
    track.step = "réécriture des questions refusées";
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
Error catalogue (reuse these keys; return it unchanged, you may append new errors): ${JSON.stringify(errors)}.
Items that stay (the replacements must not give away their answers, nor theirs yours):
${items.filter((_, i) => !failing.some((v) => v.index === i)).map((it) => `- ${it.prompt}`).join("\n")}
Rejected items and reasons:
${failing.map((v) => `- ${JSON.stringify(items[v.index])}\n  Problem: ${v.problem ?? "unspecified"}`).join("\n")}
Write ${failing.length} replacement item(s), one per rejected item, same objective and type, fixing the problem. In "new_errors", list only errors you add to the catalogue (usually none): do not repeat the catalogue or the objectives.`,
        },
      ],
      schema: replacementSchema,
      // Room for the items plus a margin: a cut-off answer loses the whole quiz.
      maxTokens: itemBudget(failing.length) + 3_000,
      toolName: "save_exit_ticket",
      toolDescription: "Save the objectives and the replacement items.",
    });
    usage.push(replacement.usage);
    errors = cleanErrors([...errors, ...replacement.data.new_errors.filter((e) => !errors.some((x) => x.key === e.key))], keys);
    const fresh = replacement.data.items.filter((it) => isWellFormed(it, keys));
    const failingIdx = failing.map((v) => v.index);
    items = items.map((it, i) => {
      const k = failingIdx.indexOf(i);
      return k >= 0 && fresh[k] ? fresh[k] : it;
    });
    track.step = "seconde vérification";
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

  return { objectives, errors, items: result.map((it) => keepKnownErrors(it, errors)), usage, dropped, retryTail: track.tail || undefined };
}

/** Unique keys, known objectives. */
function cleanErrors(errors: QuizError[], objectiveKeys: Set<string>) {
  const seen = new Set<string>();
  return errors
    .filter((e) => e.key.trim() && e.label.trim() && !seen.has(e.key) && seen.add(e.key) && objectiveKeys.has(e.objective_key))
    .map((e) => ({ ...e, short: e.short?.trim() || e.label.slice(0, 60) }));
}

/** A distractor pointing to an unknown error falls back to its own text (scoring does the same). */
export function keepKnownErrors<T extends GeneratedItem>(it: T, errors: QuizError[]): T {
  if (!it.misconceptions) return it;
  return {
    ...it,
    misconceptions: it.misconceptions.map((m) => (errors.some((e) => e.key === m.error_key) ? m : { option: m.option, misconception: m.misconception, error_key: "" })),
  };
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
    // Verdicts got longer with the independence rule (it compares every pair): ~600 tokens per item.
    maxTokens: Math.min(16_000, 2_000 + 600 * items.length),
  });
  usage.push(u);
  // Any item the checker skipped counts as not verified; a key that stands out by its length fails in code.
  return items.map((it, i) => {
    const v = data.verdicts.find((x) => x.index === i) ?? { index: i, ok: false, problem: "Not reviewed." };
    const cue = lengthCue(it.options ?? [], it.correct_option ?? null);
    return cue && v.ok ? { index: i, ok: false, problem: cue } : v;
  });
}

/**
 * A right answer noticeably longer than every wrong one gives itself away.
 * Deterministic, so the rule holds whatever the models do.
 */
export function lengthCue(options: string[], correct: number | null): string | null {
  if (correct === null || options.length < 2 || !options[correct]) return null;
  const key = options[correct].trim().length;
  const others = options.filter((_, i) => i !== correct).map((o) => o.trim().length);
  const longest = Math.max(...others);
  if (key > longest * 1.2 && key - longest >= 12) {
    return `The correct option (${key} characters) is noticeably longer than every wrong one (longest ${longest}): students can guess it from its length. Make the options similar in length.`;
  }
  return null;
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
      .map((m) => ({ ...m, option: newIndex(m.option) })),
  };
}

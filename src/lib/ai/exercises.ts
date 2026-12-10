import "server-only";
import { z } from "zod";
import { languageForPrompt } from "@/lib/i18n/languages";
import { teacherDict } from "@/lib/i18n/teacher";
import { MIXED, type PlanEntry } from "@/lib/exercises/plan";
import { RECHECK_SIZE } from "@/lib/exercises/recheck";
import { recheckCopies } from "@/lib/exercises/overlap";
import { cacheable, generateObject, TruncatedError, type Usage } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";
import { flagsTeacher, mergeRefs, recheckToRewrite, withCopies, type RecheckRef, type Verdict } from "@/lib/exercises/verdict";
import { citedSlides, slideRefExample, slidesOutOfRange } from "@/lib/slide-refs";

// ---------------------------------------------------------------- content schema

const stepSchema = z.object({
  type: z.enum(["explain", "mcq", "short", "order"]),
  prompt: z.string().describe("explain: the text to read. Otherwise the question or instruction."),
  options: z.array(z.string()).optional().describe("mcq: exactly 4 options."),
  correct_option: z.number().int().optional().describe("mcq: 0-based index of the correct option."),
  option_feedback: z
    .array(z.string())
    .optional()
    .describe("mcq: one feedback per option, same order, shown right after the student picks it. For wrong options, address the specific misconception kindly."),
  items: z.array(z.string()).optional().describe("order: 3–6 elements given IN THE CORRECT ORDER (they will be shuffled for the student)."),
  model_answer: z.string().optional().describe("short: a model answer the student compares theirs with."),
  explanation: z.string().describe("Shown after the step: why, in 1–2 sentences. Empty for explain steps."),
});

const recheckSchema = z.object({
  prompt: z.string(),
  options: z.array(z.string()).describe("Exactly 4 options."),
  correct_option: z.number().int(),
  explanation: z.string().describe("Shown after the re-check: why the right answer is right."),
});

const roundSchema = z.object({
  title: z.string().describe("Short, encouraging title for the student."),
  intro: z.string().describe("A fresh re-explanation of the idea, 80–150 words, from a different angle than the slides."),
  steps: z.array(stepSchema),
  recheck: z.array(recheckSchema).optional().describe(`Mandatory practice only: exactly ${RECHECK_SIZE} new MCQ checking the targeted idea(s).`),
});

export const exerciseSetSchema = z.object({ rounds: z.array(roundSchema) });

export type ExerciseStep = z.infer<typeof stepSchema>;
export type RecheckItem = z.infer<typeof recheckSchema>;
export type ExerciseRound = z.infer<typeof roundSchema>;
export type ExerciseContent = z.infer<typeof exerciseSetSchema>;

export const MINUTES = { fragile: 8, not_understood: 15 } as const;

const LENGTH_NOTE =
  "A previous attempt ran far too long and was cut off. Be concise: intro under 150 words, each step's text under 80 words, each feedback and explanation one or two sentences. Do not repeat yourself.";

// ---------------------------------------------------------------- prompt

export type MissedItem = {
  prompt: string;
  correct: string;
  explanation: string;
  frequentWrong?: string;
  /** Slides the quiz question was grounded in (unit deck numbers). */
  slides?: number[];
};

function system(gradeLevel: number | null, language: string) {
  const grade = gradeLevel ? `grade ${gradeLevel} (age ${gradeLevel + 5}–${gradeLevel + 6})` : "middle school";
  const lang = languageForPrompt(language);
  return `You design short practice for ${grade} Humanities students who did not fully understand today's lesson. They work in ${lang}. They will do it alone, without a teacher and without any AI: everything they read, including feedback, is written now by you.

Pedagogical brief — every exercise must:
1. Target the specific wrong idea(s) the group showed, not the topic in general: make the student see why the wrong idea is tempting and what the lesson shows instead.
2. Approach the idea from a DIFFERENT angle than the slides (the slides did not work for these students): an everyday analogy, a concrete example or story, a contrast, a simple diagram described in words.
3. Stay grounded in the lesson material provided (slides, notes, chosen documents). No new facts that the material does not support.
4. Fit the time budget.
5. End with something checkable.
6. Include all feedback now: per-option feedback for every multiple-choice step, a model answer for every short answer.
7. Send the student back to the slides that matter. Students may have the lesson's slides open beside the practice. Whenever a step, a re-check question or a feedback refers to a document of the lesson (a map, chart, table, picture, photo, video, text extract, timeline), name its slide: ${slideRefExample(language)}. When the questions the group missed rest on a document, round 1 says early (in the intro or the first step) which slide to reopen and what to look at there. Use the slide numbers of the lesson material, and only a slide that shows that document.

Step types: "explain" (a short text to read: worked example or key idea), "mcq" (4 options, one correct, per-option feedback), "short" (1–2 sentence answer, compared with a model answer), "order" (put 3–6 events or steps in order; give them in the correct order). Start with the intro, then 3–6 steps that go from guided to independent.

Use "order" only when the lesson material itself gives the sequence (a chronology, the stages of a process it describes), with every element taken from the material. Never a ranking or a sequence you invent: if the material gives none, use another step type.

MCQ options (steps and re-checks) are similar in length and detail: the right answer is never the longest or most precise one.

Length: intro 80–150 words; each step's text under 80 words; each feedback and explanation one or two sentences.

Tone: warm, encouraging, never judging; short sentences; vocabulary suited to the age group. All student-facing text in ${lang}; keep proper nouns as is.

Re-check (mandatory practice only): ${RECHECK_SIZE} NEW multiple-choice questions on the targeted idea(s), each with exactly one defensible answer. New means a different situation, example or angle: never a quiz question or an exercise step reworded. Difficulty at or slightly below the quiz questions the group missed, never harder: no extra reasoning step, no rarer vocabulary, no detail the lesson did not stress.`;
}

type Objective = { key: string; label: string };
type TargetError = { label: string; objective?: string };

function request(entry: PlanEntry, objectives: Objective[], errors: TargetError[], missed: MissedItem[], quizPrompts: string[] = []) {
  const mandatory = entry.tier === "not_understood";
  const shared = entry.group_key !== MIXED && errors.length > 0;
  const objectiveLabel = (key?: string) => objectives.find((o) => o.key === key)?.label;
  const who = shared
    ? `Error every student of this group made (the target of this practice):\n- ${errors[0].label}${objectiveLabel(errors[0].objective) ? `\n  (objective: ${objectiveLabel(errors[0].objective)})` : ""}`
    : errors.length
      ? `The students made various errors; the most common among them:\n${errors.map((e) => `- ${e.label}`).join("\n")}\nCover these, then the lesson's core idea.`
      : "No identifiable error: the students gave vague or no answers. Rebuild the lesson's core idea step by step.";
  return `Lesson objectives:
${objectives.map((o) => `- ${o.label}`).join("\n")}

Group: ${entry.studentIds.length} student(s), level ${mandatory ? "NOT UNDERSTOOD (mandatory practice; they missed most of the quiz)" : "FRAGILE (optional practice; they understood part of the lesson)"}.
${who}

Quiz questions this group got wrong (what was asked, the right answer, the group's most common wrong answer):
${missed.length ? missed.map((m, i) => `${i + 1}. ${m.prompt}${m.slides?.length ? `\n   Slides: ${m.slides.join(", ")}` : ""}\n   Right answer: ${m.correct}${m.frequentWrong ? `\n   Most common wrong answer: ${m.frequentWrong}` : ""}`).join("\n") : "(none specific)"}
${mandatory && quizPrompts.length ? `\n${quizList(quizPrompts)}\n` : ""}
Write ${
    mandatory
      ? `TWO rounds:
- round 1: about ${MINUTES.not_understood} minutes, 4–6 steps, then "recheck" with exactly ${RECHECK_SIZE} MCQ on the targeted idea(s);
- round 2 (for students who fail the round-1 re-check): about 8 minutes, yet another angle, more guided, 3–4 steps, then "recheck" with exactly ${RECHECK_SIZE} different MCQ.`
      : `ONE round of about ${MINUTES.fragile} minutes, 3–4 steps, no recheck.`
  }`;
}

/** The quiz as the writer and the corrector see it: questions a re-check must stay away from. */
function quizList(prompts: string[]) {
  return `Today's quiz questions. A re-check question must be a new question: never one of these reworded, and never the same situation with a detail changed (same idea, new situation or angle):
${prompts.map((p, i) => `Q${i + 1}. ${p}`).join("\n")}`;
}

const verdictSchema = z.object({
  ok: z.boolean(),
  problem: z
    .string()
    .optional()
    .describe("If not ok: each problem in the teacher's language (the teacher reads it): round and step, what is wrong, what would be right."),
  serious: z
    .boolean()
    .describe(
      "Always present; false when ok. If not ok: true when at least one problem could teach something wrong (a wrong or arguable answer key, a factual error, feedback that contradicts its option, a wrong order); false when every problem is about form (a right answer longer than the others), closeness to a quiz question, difficulty or wording.",
    ),
  reworded: z
    .array(z.object({ round: z.number().int(), question: z.number().int() }))
    .optional()
    .describe(
      "Re-check questions (1-based round and question number) that ask one of today's quiz questions again: reworded, or the same question moved to another setting. Empty or left out when there is none.",
    ),
});

const patchItemSchema = z.object({
  round: z.number().int().describe("1-based round number."),
  target: z.enum(["title", "intro", "step", "recheck"]),
  index: z.number().int().describe("step / recheck: 1-based number of the step or re-check question; 0 for title and intro."),
  field: z
    .enum(["text", "prompt", "explanation", "model_answer", "option", "option_feedback", "order_item", "correct_option"])
    .describe('"text" for title and intro. "option", "option_feedback", "order_item" use `option`. "correct_option": put the new 0-based index in `text`.'),
  option: z.number().int().describe("0-based option / order item index; -1 when not used."),
  text: z.string().describe("The complete replacement text, in the students' language."),
});

/**
 * One output schema for writing a set and for correcting it. The API's prompt
 * cache does not survive a change of output format, so with two schemas the
 * correction paid the whole lesson context again (plus the cache write).
 * Same trick as quiz preparation's `stepSchema`.
 */
const setOrPatchSchema = z.object({
  rounds: z.array(roundSchema).optional().describe("Writing a practice: the rounds. Leave out when correcting."),
  patches: z.array(patchItemSchema).optional().describe("Correcting a practice: the minimal list of replacements. Leave out when writing."),
});

type Patch = z.infer<typeof patchItemSchema>;

/**
 * Kept with each set (`exercise_sets.generation`) to audit it afterwards: the
 * models and code version (the prompts are in the code at that commit), what
 * the writer was given, its first draft, every review and every correction.
 */
export type GenerationLog = {
  at: string;
  commit: string | null;
  writer: string;
  reviewer: string;
  inputs: {
    tier: string;
    group: string;
    students: number;
    optional_students: number;
    objectives: string[];
    errors: string[];
    missed: MissedItem[];
    quiz: string[];
  };
  draft: ExerciseContent;
  reviews: Verdict[];
  corrections: Patch[][];
  /** The extra pass on re-check questions that repeat the quiz, when it ran: kept, or reverted because the new questions had a serious problem. */
  recheck_rewrite?: "kept" | "reverted";
  /** Token counts of every call, in order (cache reads and writes included), to check the prompt cache. */
  calls?: Usage[];
};

/** Patch rounds after a failed review: only the faulty passages are rewritten. One round:
 * in a Dec 2026 test (4 sets, small sample) a second round fixed 1 set and no review found a
 * serious problem, for a second Sonnet call and review on every set that still failed.
 * Leftovers stay logged and flagged as usual. */
const PATCH_ROUNDS = 1;

/**
 * Write one exercise set, check it with a second model, then correct only
 * the faulty passages (one round) if the check fails. The lesson
 * context is cached across the class's groups.
 */
export async function generateExerciseSet(
  ctx: LessonContext,
  opts: {
    language: string;
    teacherLanguage?: string;
    entry: PlanEntry;
    objectives: Objective[];
    errors: TargetError[];
    missed: MissedItem[];
    /** Every scored quiz question, in order: the re-check must not reword one. */
    quizPrompts: string[];
  },
): Promise<{ content: ExerciseContent; checkerPassed: boolean; checkerNote?: string; flagTeacher: boolean; usage: Usage[]; log: GenerationLog }> {
  const usage: Usage[] = [];
  const blocks = cacheable(ctx.blocks);
  const sys = system(ctx.gradeLevel, opts.language);
  const req = request(opts.entry, opts.objectives, opts.errors, opts.missed, opts.quizPrompts);
  const tl = opts.teacherLanguage ?? "fr";
  const mandatory = opts.entry.tier === "not_understood";

  const write = async (extra?: string) => {
    const call = (note?: string, maxTokens = mandatory ? 16_000 : 8_000) =>
      generateObject({
        model: MODELS.design,
        system: sys,
        content: [...blocks, { type: "text", text: [req, extra, note, "Answer with `rounds` (leave `patches` out)."].filter(Boolean).join("\n\n") }],
        schema: setOrPatchSchema,
        maxTokens,
      });
    let res;
    try {
      res = await call();
    } catch (e) {
      // A runaway answer: retry once, shorter and with more room.
      if (!(e instanceof TruncatedError)) throw e;
      usage.push(e.usage);
      res = await call(LENGTH_NOTE, mandatory ? 24_000 : 12_000);
    }
    usage.push(res.usage);
    if (!res.data.rounds?.length) throw new Error(teacherDict(tl).ai.exerciseIncomplete);
    return normalize({ rounds: res.data.rounds }, mandatory, tl);
  };

  const quiz: QuizForReview = {
    prompts: opts.quizPrompts,
    missed: opts.missed,
    targets: opts.errors.map((e) => e.label),
    shared: opts.entry.group_key !== MIXED && opts.errors.length > 0,
  };
  let content = await write();
  const log: GenerationLog = {
    at: new Date().toISOString(),
    commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    writer: MODELS.design,
    reviewer: MODELS.fast,
    inputs: {
      tier: opts.entry.tier,
      group: opts.entry.group_key,
      students: opts.entry.studentIds.length,
      optional_students: opts.entry.optionalStudentIds.length,
      objectives: opts.objectives.map((o) => o.label),
      errors: opts.errors.map((e) => e.label),
      missed: opts.missed,
      quiz: opts.quizPrompts,
    },
    draft: structuredClone(content),
    reviews: [],
    corrections: [],
  };
  let verdict = await review(blocks, content, quiz, ctx, opts.language, usage, tl);
  log.reviews.push(verdict);
  // Targeted correction: the model returns only the passages to replace
  // (a few hundred tokens), instead of rewriting the whole set.
  const correct = async (instruction: string, keep: (p: Patch) => boolean = () => true): Promise<boolean> => {
    let patch;
    try {
      patch = await generateObject({
        model: MODELS.design,
        system: sys,
        content: [
          ...blocks,
          {
            type: "text",
            text: `${req}

You already wrote this practice:
${JSON.stringify(content)}

${instruction}`,
          },
        ],
        schema: setOrPatchSchema,
        maxTokens: 8_000,
      });
    } catch (e) {
      // A correction cut off is dropped: the set stays as it is, flagged for the teacher.
      if (!(e instanceof TruncatedError)) throw e;
      usage.push(e.usage);
      return false;
    }
    usage.push(patch.usage);
    const patches = (patch.data.patches ?? []).filter(keep);
    if (!patches.length) return false; // no replacement given: the set stays as it is
    log.corrections.push(patches);
    let patched: ExerciseContent;
    try {
      patched = normalize(applyPatches(content, patches), mandatory, tl);
    } catch {
      return false; // a correction that breaks the structure is discarded
    }
    content = patched;
    verdict = await review(blocks, content, quiz, ctx, opts.language, usage, tl);
    log.reviews.push(verdict);
    return true;
  };
  for (let i = 0; i < PATCH_ROUNDS && !verdict.ok; i++) {
    const done = await correct(`A reviewer found these problems:
${verdict.problem ?? "(unspecified)"}

Fix ONLY these problems, staying faithful to the lesson material. Return the minimal list of replacements in \`patches\` (leave \`rounds\` out); leave everything else untouched. If an answer key changes, also fix the feedback and explanation that depend on it. A re-check question you rewrite stays on the idea(s) this practice targets and is a new question: never a quiz question reworded.`);
    if (!done) break;
  }
  // One more call, only when what is left is re-check questions that ask the
  // quiz again and nothing that could teach something wrong: those questions
  // alone are rewritten, from another angle than the fact the quiz asked.
  const again = mandatory ? recheckToRewrite(verdict) : [];
  if (again.length) {
    const before = { content, verdict };
    const done = await correct(
      `${rewriteRecheckNote(again, verdict.problem)}

Return the replacements in \`patches\` (leave \`rounds\` out) and touch nothing else.`,
      (p) => p.target === "recheck" && again.some((r) => r.round === p.round && r.question === p.index),
    );
    // Never trade a repeated question for a wrong one: if the new questions
    // bring a problem that could teach something wrong, the set from before
    // this pass is the one published (its review stays the verdict).
    if (done && flagsTeacher(verdict)) {
      ({ content, verdict } = before);
      log.recheck_rewrite = "reverted";
    } else if (done) log.recheck_rewrite = "kept";
  }
  return {
    content,
    checkerPassed: verdict.ok,
    checkerNote: verdict.ok ? undefined : verdict.problem,
    flagTeacher: flagsTeacher(verdict),
    usage,
    log: { ...log, calls: usage },
  };
}

/**
 * The instruction for the extra pass on re-check questions that repeat the
 * quiz: asking the same fact in new words is what failed, so the question
 * must come at the idea another way.
 */
function rewriteRecheckNote(refs: RecheckRef[], problem: string | undefined) {
  return `A reviewer found that these re-check questions ask one of today's quiz questions again (a student who has just read the quiz's answers would pass them from memory):
${refs.map((r) => `- round ${r.round}, re-check question ${r.question}`).join("\n")}

The reviewer's notes:
${problem ?? "(unspecified)"}

Rewrite ONLY these re-check questions, each as a question no quiz question asks. Stay on the idea(s) this practice targets, but do not ask the same fact again in other words or in another setting: ask why it is so, what follows from it, which statement about a new case is right, or which sentence shows the wrong idea. For each one give the new prompt, all four options (similar in length, exactly one defensible answer), the correct_option if it changes, and the explanation. Use only what the lesson material states: no new fact, right or consequence the slides do not give (nothing about selling, inheriting or leaving the land unless a slide says it). If the material is too thin for a 'why' question, ask which sentence of a slide proves the idea, or which statement shows the wrong idea. Not harder than the quiz questions the group missed, and different from the other re-check questions of its round.`;
}

function applyPatches(content: ExerciseContent, patches: Patch[]): ExerciseContent {
  const next = structuredClone(content);
  for (const p of patches) {
    const round = next.rounds[p.round - 1];
    if (!round) continue;
    if (p.target === "title") round.title = p.text;
    else if (p.target === "intro") round.intro = p.text;
    else if (p.target === "step") {
      const step = round.steps[p.index - 1];
      if (!step) continue;
      if (p.field === "prompt" || p.field === "text") step.prompt = p.text;
      else if (p.field === "explanation") step.explanation = p.text;
      else if (p.field === "model_answer") step.model_answer = p.text;
      else if (p.field === "option" && step.options?.[p.option] !== undefined) step.options[p.option] = p.text;
      else if (p.field === "option_feedback" && step.option_feedback?.[p.option] !== undefined) step.option_feedback[p.option] = p.text;
      else if (p.field === "order_item" && step.items?.[p.option] !== undefined) step.items[p.option] = p.text;
      else if (p.field === "correct_option" && /^[0-3]$/.test(p.text.trim())) step.correct_option = Number(p.text.trim());
    } else {
      const q = round.recheck?.[p.index - 1];
      if (!q) continue;
      if (p.field === "prompt" || p.field === "text") q.prompt = p.text;
      else if (p.field === "explanation") q.explanation = p.text;
      else if (p.field === "option" && q.options[p.option] !== undefined) q.options[p.option] = p.text;
      else if (p.field === "correct_option" && /^[0-3]$/.test(p.text.trim())) q.correct_option = Number(p.text.trim());
    }
  }
  return next;
}

/** Every student-facing text of a set, for the slide-number check. */
function setTexts(content: ExerciseContent): string[] {
  return content.rounds.flatMap((r) => [
    r.title,
    r.intro,
    ...r.steps.flatMap((st) => [st.prompt, st.explanation, st.model_answer ?? "", ...(st.options ?? []), ...(st.option_feedback ?? []), ...(st.items ?? [])]),
    ...(r.recheck ?? []).flatMap((q) => [q.prompt, q.explanation, ...q.options]),
  ]);
}

/** What the reviewer compares the re-check with: every quiz question, those the group missed, and what the set targets. */
type QuizForReview = { prompts: string[]; missed: MissedItem[]; targets: string[]; shared: boolean };

function quizForReview(quiz: QuizForReview) {
  return `Today's quiz questions (no re-check question may reword one of them):
${quiz.prompts.map((p, i) => `Q${i + 1}. ${p}`).join("\n") || "(none)"}

What this practice targets${quiz.shared ? " (the error every student of the group made)" : " (the group's most common errors, then the lesson's core idea)"}:
${quiz.targets.map((t) => `- ${t}`).join("\n") || "- the lesson's core idea"}

Quiz questions this group missed (they set the level: a re-check question is at that level or slightly easier; the re-check does NOT have to cover each of them):
${quiz.missed.map((m) => `- ${m.prompt}\n  Right answer: ${m.correct}`).join("\n") || "(none specific)"}`;
}

/**
 * Model review, then the code check for reworded quiz questions. A copy found
 * in code fails the set even if the model passed it, so the correction loop
 * rewrites that question.
 */
async function review(
  blocks: ReturnType<typeof cacheable>,
  content: ExerciseContent,
  quiz: QuizForReview,
  range: { from: number; to: number },
  language: string,
  usage: Usage[],
  teacherLanguage = "fr",
): Promise<Verdict> {
  const model = await reviewByModel(blocks, content, quiz, language, usage, teacherLanguage);
  const copies = recheckCopies(content.rounds, quiz.prompts);
  const t = teacherDict(teacherLanguage).ai;
  const wrongSlides = slidesOutOfRange(citedSlides(...setTexts(content)), range.from, range.to);
  const verdict = withCopies(
    model,
    copies.map((c) => t.recheckCopy(c.round, c.question, c.quizIndex + 1)),
    wrongSlides.length ? [t.slideOutOfRange(wrongSlides, range.from, range.to)] : [],
  );
  // Only questions that exist: the reviewer's numbers are not trusted blindly.
  const exists = (r: RecheckRef) => Boolean(content.rounds[r.round - 1]?.recheck?.[r.question - 1]);
  const reworded = mergeRefs(model.ok ? [] : model.reworded, copies).filter(exists);
  return { ...verdict, reworded };
}


async function reviewByModel(
  blocks: ReturnType<typeof cacheable>,
  content: ExerciseContent,
  quiz: QuizForReview,
  language: string,
  usage: Usage[],
  teacherLanguage = "fr",
) {
  const ask = (maxTokens: number) => generateObject({
    model: MODELS.fast,
    system: `You review practice exercises for middle-school Humanities, written in ${languageForPrompt(language)}. ok = true only if: every MCQ (steps and re-check) has exactly one defensible correct answer and the key is right; per-option feedback matches each option; no right answer stands out by being longer or more detailed than the wrong ones; "order" items are given in a correct order; facts, dates and figures are correct and supported by the lesson material (check every computed duration); no absolute claim the material does not support; language is clear and age-appropriate; a slide number cited shows the document the text describes (the lesson material says which PDF page is which slide); each re-check question is on the idea(s) this practice targets (listed with the exercises) or on the lesson's core idea, is a new question (not one of the quiz questions reworded, nor the same question moved to another setting: list every such re-check question in "reworded") and is not harder than the quiz questions the group missed (no extra reasoning step, no rarer vocabulary, no detail the lesson did not stress). The practice targets one error on purpose: a re-check that leaves out other quiz questions the group missed is NOT a problem, and never ask for a re-check question on each missed quiz question. Be strict on answer keys and facts. Write each problem in ${languageForPrompt(teacherLanguage)}, for the teacher, in one or two sentences: where (round number and step number, counted from 1; never the JSON field or step type names), what is wrong, what would be right. Judge the exercises only: the course or level name in the material is not part of them. At most 6 problems, the most serious first. Always set serious: true only if a problem could teach something wrong (key, fact, feedback, order); false otherwise (a wrong slide number is not serious), and false when ok.`,
    content: [...blocks, { type: "text", text: `Exercises to review:\n${JSON.stringify(content)}\n\n${quizForReview(quiz)}` }],
    schema: verdictSchema,
    maxTokens,
  });
  try {
    const { data, usage: u } = await ask(6_000);
    usage.push(u);
    return data;
  } catch (e) {
    // A review cut off says nothing: one retry with more room, else the set is flagged, not lost.
    if (!(e instanceof TruncatedError)) throw e;
    usage.push(e.usage);
    try {
      const { data, usage: u } = await ask(12_000);
      usage.push(u);
      return data;
    } catch (e2) {
      if (!(e2 instanceof TruncatedError)) throw e2;
      usage.push(e2.usage);
      return { ok: false, serious: true, problem: teacherDict(teacherLanguage).ai.reviewIncomplete };
    }
  }
}

/** Keep only well-formed steps; enforce round count and re-check size. */
function normalize(content: ExerciseContent, mandatory: boolean, teacherLanguage = "fr"): ExerciseContent {
  const t = teacherDict(teacherLanguage).ai;
  const rounds = content.rounds.slice(0, mandatory ? 2 : 1).map((r) => ({
    ...r,
    steps: r.steps.filter((s) => {
      if (s.type === "mcq") {
        return s.options?.length === 4 && typeof s.correct_option === "number" && s.correct_option >= 0 && s.correct_option < 4;
      }
      if (s.type === "order") return (s.items?.length ?? 0) >= 3;
      return Boolean(s.prompt.trim());
    }),
    recheck: mandatory
      ? (r.recheck ?? []).filter((q) => q.options.length === 4 && q.correct_option >= 0 && q.correct_option < 4).slice(0, RECHECK_SIZE)
      : undefined,
  }));
  if (!rounds.length || rounds.some((r) => r.steps.length === 0)) throw new Error(t.exerciseIncomplete);
  if (mandatory && (rounds.length < 2 || rounds.some((r) => (r.recheck?.length ?? 0) < RECHECK_SIZE))) {
    throw new Error(t.mandatoryIncomplete);
  }
  return { rounds };
}

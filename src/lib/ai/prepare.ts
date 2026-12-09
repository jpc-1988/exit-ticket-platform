import "server-only";
import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadBank } from "@/lib/bank";
import { adoptBankItem, applyReuse, maxReuse, selectCandidates, type BankGroup } from "@/lib/bank-core";
import { teacherDict } from "@/lib/i18n/teacher";
import type { ReviewCandidate } from "@/lib/review";
import { earlierLessonText } from "@/lib/review";
import type { Database, Json } from "@/lib/supabase/database.types";
import { cacheable, generateObject, TruncatedError, type Usage } from "./client";
import { estimateCostUsd } from "./cost";
import { buildLessonContext, type LessonContext } from "./lesson-context";
import { openQuestionToKeep } from "@/lib/quiz-keep";
import { MODELS } from "./models";
import {
  check,
  cleanErrors,
  errorSchema,
  generationSystem,
  isWellFormed,
  itemSchema,
  keepKnownErrors,
  objectiveSchema,
  shuffleOptions,
  type GeneratedItem,
  type QuizError,
  type QuizOptions,
} from "./quiz";
import { generateReviewItems, type ReviewItem } from "./review";

/*
 * Quiz preparation as small, resumable steps (CLAUDE.md: no teacher review,
 * so quality and reliability come from the pipeline):
 *
 *   plan    one call: objectives, error catalogue, and what each item checks;
 *           may keep good questions of the unit's bank instead (lib/bank-core.ts)
 *   write   items written in parallel, two per call (+ review questions)
 *   check   checker in parallel, each call seeing the whole quiz (independence)
 *   fix     refused items rewritten in parallel, then checked again
 *   finish  items saved, join code, session ready
 *
 * The state lives in sessions.generation.prep and is saved after every step,
 * so a failed call is retried alone and a cut request resumes where it was.
 * A call that keeps failing moves to a stronger model. The page drives the
 * steps (and after() starts them), a claim keeps two requests apart.
 */

type Client = SupabaseClient<Database>;

const slotSchema = z.object({
  objective_key: z.string(),
  type: z.enum(["mcq", "short"]),
  focus: z.string().describe("What exactly this item checks (one sentence, in the teacher's language). Two slots never check the same thing."),
  answer: z.string().describe("The right answer's idea, in a few words of the teacher's language (so items written separately do not give it away)."),
  source_slides: z.array(z.number().int()),
  error_keys: z.array(z.string()).describe("Catalogue errors this item's wrong options (or a wrong short answer) would reveal: 2–3 for an mcq, 1–2 for a short answer."),
  reuse: z.string().optional().describe('Plan step only, when a question bank is given: the id ("B1", …) of the bank question this slot keeps unchanged. Omit for a new question.'),
});

/**
 * One schema for the plan and the writers. Structured outputs put the schema
 * in the prompt prefix: with the same schema (and system and slides), the
 * plan call caches the lesson and the parallel writers read it instead of
 * each paying to cache it again. Code checks that each step filled its part.
 */
const stepSchema = z.object({
  objectives: z.array(objectiveSchema).optional().describe("Plan step only."),
  errors: z.array(errorSchema).optional().describe("Plan step only."),
  slots: z.array(slotSchema).optional().describe("Plan step only."),
  items: z.array(itemSchema).optional().describe("Writing step only."),
});

type Slot = z.infer<typeof slotSchema> & {
  item?: GeneratedItem;
  writeTries: number;
  checkTries: number;
  fixTries: number;
  /** Successful rewrites after a refusal (two rounds at most). */
  rewrites: number;
  /** `form`: refused only because the key could be guessed from its form (rule 7), not for a fact or a key. */
  verdict?: { ok: boolean; problem?: string; unverified?: boolean; form?: boolean; independence?: boolean };
  /** Taken from the bank (the earlier question's id); cleared if the checker made us rewrite it. */
  reused?: string;
};

type Phase = "plan" | "write" | "check" | "fix" | "finish";

export type PrepState = {
  v: 1;
  started_at: string;
  phase: Phase;
  tries: { plan: number; finish: number };
  objectives?: z.infer<typeof objectiveSchema>[];
  errors?: QuizError[];
  slots: Slot[];
  review: null | {
    count: number;
    targets: ReviewCandidate[];
    tries: number;
    done: boolean;
    items: ReviewItem[];
    problems: string[];
  };
  usage: Usage[];
  /** Question bank: questions offered to the plan and kept. */
  bank?: { offered: number; reused: number };
  /** Cost of the first writing calls and the items they wrote, to estimate what the bank saved. */
  writing?: { usd: number; items: number };
  phases: { phase: Phase; ms: number }[];
  /** What went wrong and was retried (diagnosis, French or API text). */
  log: string[];
};

/** Tries per call before giving up on it; from the third, the fallback model. */
const MAX_PLAN = 4;
const MAX_WRITE = 4;
const MAX_CHECK = 3;
const MAX_FIX = 3;
const MAX_REWRITES = 2;
const MAX_REVIEW = 3;
const MAX_FINISH = 3;
/** Items per writing call, and per checking call. */
const WRITE_CHUNK = 2;
const CHECK_CHUNK = 3;
/** One request starts no new step after this, so it ends well within the 300 s limit. */
const REQUEST_BUDGET_MS = 130_000;
/** A claim covers one step (calls time out at 80 s, one SDK retry). */
const CLAIM_MS = 200_000;
const CALL = { timeoutMs: 80_000, maxRetries: 1 };

const modelFor = (tries: number) => (tries <= 2 ? MODELS.design : MODELS.fallback);

export function initialPrep(review: { count: number; targets: ReviewCandidate[] } | null): PrepState {
  return {
    v: 1,
    started_at: new Date().toISOString(),
    phase: "plan",
    tries: { plan: 0, finish: 0 },
    slots: [],
    review: review?.targets.length ? { ...review, tries: 0, done: false, items: [], problems: [] } : null,
    usage: [],
    phases: [],
    log: [],
  };
}

// ---------------------------------------------------------------- progress

export type PrepProgress = {
  status: string;
  error: string | null;
  steps: { label: string; state: "done" | "active" | "todo" }[];
  startedAt: string | null;
  /** Something was retried: shown so the wait is explained. */
  retrying: boolean;
};

export function prepProgress(status: string, error: string | null, generation: Json | null, lang = "fr"): PrepProgress {
  const t = teacherDict(lang).prep;
  const prep = (generation as { prep?: PrepState } | null)?.prep;
  const order: Phase[] = ["plan", "write", "check", "fix", "finish"];
  const at = prep ? order.indexOf(prep.phase) : 0;
  const written = prep?.slots.filter((s) => s.item).length ?? 0;
  const total = prep?.slots.length ?? 0;
  const state = (i: number) => (status === "ready" || i < at ? "done" : i === at ? "active" : "todo") as "done" | "active" | "todo";
  const fixing = prep?.slots.some((s) => s.rewrites > 0) ?? false;
  return {
    status,
    error,
    startedAt: prep?.started_at ?? null,
    retrying: (prep?.log.length ?? 0) > 0,
    steps: [
      { label: t.stepPlan, state: state(0) },
      { label: t.stepWrite(written, total), state: state(1) },
      { label: t.stepCheck, state: at > 2 || status === "ready" ? "done" : at === 2 ? "active" : "todo" },
      ...(fixing || at === 3 ? [{ label: t.stepFix, state: (at === 3 ? "active" : fixing ? "done" : "todo") as "done" | "active" | "todo" }] : []),
      { label: t.stepFinish, state: state(4) },
    ],
  };
}

// ---------------------------------------------------------------- driver

/**
 * Advance a preparation as far as one request allows. Returns null when
 * another request holds it (the caller just shows progress).
 */
export async function runPreparation(admin: Client, sessionId: string): Promise<"busy" | "done" | "more"> {
  const started = Date.now();
  if (!(await claim(admin, sessionId))) return "busy";
  try {
    const { data: s } = await admin
      .from("sessions")
      .select("id, status, section_id, unit_id, slide_from, slide_to, voice_note, settings, generation, section:sections(course:courses(teacher_id))")
      .eq("id", sessionId)
      .single();
    if (!s || s.status !== "generating") return "done";
    const prep = (s.generation as { prep?: PrepState } | null)?.prep;
    if (!prep) return "done";
    const settings = s.settings as {
      language: string;
      item_count: number;
      short_items: number;
      difficulty: QuizOptions["difficulty"];
      document_ids?: string[];
      teacher_language?: string;
      bank?: { reuse: boolean; cross_class: boolean };
    };
    const opts: QuizOptions & { count: number; shortCount: number } = {
      itemCount: settings.item_count,
      shortItems: settings.short_items,
      difficulty: settings.difficulty,
      language: settings.language,
      teacherLanguage: settings.teacher_language ?? "fr",
      count: settings.item_count,
      shortCount: Math.min(settings.short_items, settings.item_count),
    };
    const ctx = await buildLessonContext(admin, {
      unitId: s.unit_id,
      from: s.slide_from,
      to: s.slide_to,
      teacherNote: s.voice_note,
      documentIds: settings.document_ids ?? [],
    });
    const run: Run = {
      admin,
      sessionId,
      ctx,
      // Same system prompt and lesson blocks for plan and writers: the slides are cached once.
      cached: { ...ctx, blocks: cacheable(ctx.blocks) },
      system: generationSystem(opts, ctx.gradeLevel, false),
      opts,
      prep,
      bank: settings.bank?.reuse
        ? {
            unitId: s.unit_id,
            teacherId: s.section?.course?.teacher_id ?? null,
            target: {
              sectionId: s.section_id,
              language: opts.language,
              teacherLanguage: opts.teacherLanguage ?? "fr",
              from: s.slide_from,
              to: s.slide_to,
              crossClass: settings.bank.cross_class,
              now: new Date(),
            },
          }
        : null,
      save: async () => {
        await admin.from("sessions").update({ generation: { prep } as unknown as NonNullable<Json> }).eq("id", sessionId);
      },
    };

    while (Date.now() - started < REQUEST_BUDGET_MS) {
      await claim(admin, sessionId, true);
      const t0 = Date.now();
      const phase = prep.phase;
      const outcome = await STEPS[phase](run);
      prep.phases.push({ phase, ms: Date.now() - t0 });
      if (outcome === "failed" || outcome === "ready") return "done";
      await run.save();
    }
    return "more";
  } finally {
    await admin.from("sessions").update({ prep_claimed_at: null }).eq("id", sessionId);
  }
}

async function claim(admin: Client, sessionId: string, refresh = false) {
  const now = new Date();
  let q = admin.from("sessions").update({ prep_claimed_at: now.toISOString() }).eq("id", sessionId);
  if (!refresh) q = q.or(`prep_claimed_at.is.null,prep_claimed_at.lt.${new Date(now.getTime() - CLAIM_MS).toISOString()}`);
  const { data } = await q.select("id");
  return Boolean(data?.length);
}

type Run = {
  admin: Client;
  sessionId: string;
  ctx: LessonContext;
  cached: LessonContext;
  system: string;
  opts: QuizOptions & { count: number; shortCount: number };
  prep: PrepState;
  /** Reuse from the question bank, if the teacher left it on. */
  bank: null | { unitId: string; teacherId: string | null; target: Parameters<typeof selectCandidates>[1] };
  save: () => Promise<void>;
};

type Outcome = "next" | "failed" | "ready";

const STEPS: Record<Phase, (r: Run) => Promise<Outcome>> = { plan, write, check: verify, fix, finish };

function note(prep: PrepState, what: string, e: unknown) {
  if (e instanceof TruncatedError) prep.usage.push(e.usage);
  const msg = e instanceof Error ? e.message : String(e);
  prep.log.push(`${what} : ${msg}`.slice(0, 300));
  console.error(`[prep] ${what}`, e);
}

async function fail(r: Run, message: string) {
  await r.admin
    .from("sessions")
    .update({ status: "failed", error: message, generation: { prep: r.prep } as unknown as NonNullable<Json> })
    .eq("id", r.sessionId);
  return "failed" as const;
}

// ---------------------------------------------------------------- plan

async function plan(r: Run): Promise<Outcome> {
  const { prep, opts } = r;
  prep.tries.plan++;
  await r.save();
  const last = prep.tries.plan >= MAX_PLAN;
  const candidates = await bankCandidates(r);
  const refs = new Map(candidates.map((g, k) => [`B${k + 1}`, g]));
  try {
    const { data, usage } = await generateObject({
      model: modelFor(prep.tries.plan),
      system: r.system,
      content: [
        ...r.cached.blocks,
        {
          type: "text",
          text: `This exit ticket is prepared in steps. Step 1 only: the objectives, the error catalogue, and the plan of the ${opts.count} items (no item text yet).
For each item, a slot: its objective, its type, what exactly it checks ("focus"), the idea of its right answer, its source slides, and the catalogue errors its wrong answers would reveal.
- exactly ${opts.count} slots: ${opts.count - opts.shortCount} "mcq" and ${opts.shortCount} "short";
- slots spread across the objectives, in the order the quiz will ask them;
- every slot checks something different, and no slot's wording could give away another's answer: the items are written separately from this plan;
- error_keys use the catalogue's keys only.
Be brief: focus and answer in one short sentence each, error labels in one sentence.${prep.log.some((l) => l.startsWith("plan")) ? " A previous attempt was cut off for length: be terser still, at most 6 errors." : ""}`,
        },
        // After the slides (not in the cached prefix the writers share).
        ...(candidates.length ? [{ type: "text" as const, text: bankText(candidates, opts.count) }] : []),
      ],
      schema: stepSchema,
      // ~450 tokens per slot plus objectives and catalogue; 6,000 was cut off at 14 items on 25 slides.
      maxTokens: Math.min(16_000, 4_000 + 600 * opts.count),
      ...CALL,
    });
    prep.usage.push(usage);
    const objectives = data.objectives ?? [];
    const keys = new Set(objectives.map((o) => o.key));
    const slots = (data.slots ?? []).filter((s) => keys.has(s.objective_key));
    if (!objectives.length || (slots.length < opts.count && !last) || !slots.length) {
      throw new Error(`plan incomplet (${slots.length}/${opts.count} questions)`);
    }
    prep.objectives = objectives;
    prep.errors = cleanErrors(data.errors ?? [], keys);
    const types = new Map([...refs].map(([ref, g]) => [ref, g.item.type]));
    const planned = balanceTypes(applyReuse(slots.slice(0, opts.count), types, opts.count, opts.shortCount), opts.shortCount);
    prep.slots = planned.map(({ reuse, ...s }) => {
      const slot: Slot = { ...s, writeTries: 0, checkTries: 0, fixTries: 0, rewrites: 0 };
      const g = reuse ? refs.get(reuse) : undefined;
      if (!g) return slot;
      // The earlier question as it was, its wrong options tied to the new catalogue.
      const { item, addErrors } = adoptBankItem(g, { ...s, reuse }, prep.errors ?? [], reuse!);
      prep.errors = [...(prep.errors ?? []), ...addErrors.map((e) => ({ key: e.key, label: e.label, short: e.short ?? e.label, objective_key: e.objective_key ?? s.objective_key }))];
      return isWellFormed(item, keys) ? { ...slot, item, reused: g.item.id } : slot;
    });
    prep.bank = { offered: candidates.length, reused: prep.slots.filter((s) => s.reused).length };
    prep.phase = "write";
    return "next";
  } catch (e) {
    note(prep, `plan (essai ${prep.tries.plan})`, e);
    if (last) return fail(r, teacherDict(r.opts.teacherLanguage).prep.planFailed);
    return "next";
  }
}

/** Exactly `shortCount` short answers, whatever the plan said (a question kept from the bank keeps its type). */
function balanceTypes<T extends { type: "mcq" | "short"; reuse?: string }>(slots: T[], shortCount: number): T[] {
  const out = slots.map((s) => ({ ...s }));
  let shorts = out.filter((s) => s.type === "short").length;
  for (let i = out.length - 1; i >= 0 && shorts > shortCount; i--) {
    if (out[i].type === "short" && !out[i].reuse) {
      out[i].type = "mcq";
      shorts--;
    }
  }
  for (let i = out.length - 1; i >= 0 && shorts < shortCount; i--) {
    if (out[i].type === "mcq" && !out[i].reuse) {
      out[i].type = "short";
      shorts++;
    }
  }
  return out;
}

/** Good questions of the unit's bank for this quiz; none if reuse is off or the bank cannot be read. */
async function bankCandidates(r: Run): Promise<BankGroup[]> {
  if (!r.bank || maxReuse(r.opts.count) < 1) return [];
  try {
    const groups = await loadBank(r.admin, r.bank.unitId, r.bank.teacherId ?? undefined);
    return selectCandidates(groups, r.bank.target, r.opts.count);
  } catch (e) {
    note(r.prep, "banque de questions", e);
    return [];
  }
}

function bankText(candidates: BankGroup[], count: number) {
  const describe = (g: BankGroup, k: number) => {
    const it = g.item;
    const head = `B${k + 1} (${it.type}, slides ${it.source_slides.join(", ") || `${g.session.slide_from}–${g.session.slide_to}`}, ${Math.round((g.pCorrect ?? 0) * 100)}% right over ${g.answered} answers): ${it.prompt}`;
    if (it.type === "short") return `${head}\n   Expected: ${(it.rubric as { expected?: string } | null)?.expected ?? ""}`;
    const wrong = it.misconceptions.filter((m) => m.option !== it.correct_option).sort((a, b) => a.option - b.option);
    return `${head}
${(it.options ?? []).map((o, i) => `   ${i === it.correct_option ? "[right]" : `[wrong ${wrong.findIndex((m) => m.option === i) + 1}]`} ${o}`).join("\n")}
   Wrong ideas, in order: ${wrong.map((m, j) => `${j + 1}. ${g.session.errors.find((e) => e.key === m.error_key)?.label ?? m.misconception}`).join(" ")}`;
  };
  return `Question bank: questions of earlier quizzes on these slides, given to other students, that worked (right answer clear, neither too easy nor too hard). You may keep at most ${maxReuse(count)} of them instead of planning new ones: for a slot that keeps one, set "reuse" to its id, give it that question's type and an objective of today, and still fill focus and answer (the writers of the other slots only see the plan).
- keep one only if it checks exactly something today's objectives need, as well as a new question would; prefer new questions where today's lesson or the teacher's note differs;
- a kept question still counts in the mcq / short numbers above, and the other slots must not check the same thing nor give its answer away;
- for a kept mcq, error_keys are the catalogue keys of its wrong ideas, in the order listed (add those wrong ideas to the catalogue if they are not there).
${candidates.map(describe).join("\n")}`;
}

// ---------------------------------------------------------------- write

function planText(prep: PrepState) {
  return `Objectives: ${JSON.stringify(prep.objectives)}
Error catalogue: ${JSON.stringify(prep.errors?.map(({ key, label, objective_key }) => ({ key, label, objective_key })))}
Plan of the whole quiz (slot number: objective, type, what it checks → right answer):
${prep.slots.map((s, i) => `${i + 1}. ${s.objective_key}, ${s.type}: ${s.focus} → ${s.answer}`).join("\n")}`;
}

async function writeSlots(r: Run, indices: number[], tries: number, rejected?: { item: GeneratedItem; problem: string }) {
  const { prep } = r;
  const slots = indices.map((i) => prep.slots[i]);
  const ask = rejected
    ? `A reviewer rejected the item of slot ${indices[0] + 1}:\n${JSON.stringify(rejected.item)}\nProblem: ${rejected.problem}\nWrite ONE replacement item for this slot, fixing the problem.`
    : `Write ONLY the item(s) of slot(s) ${indices.map((i) => i + 1).join(" and ")}, in that order.`;
  const { data, usage } = await generateObject({
    model: modelFor(tries),
    system: r.system,
    content: [
      ...r.cached.blocks,
      {
        type: "text",
        text: `This exit ticket is prepared in steps; its plan is fixed:\n${planText(prep)}

${ask}
Each item follows its slot: same objective_key and type, checks its focus, grounded in its slides. Wrong options reflect catalogue errors (use their keys, preferably the slot's: ${slots.map((s) => s.error_keys.join(", ")).join(" / ")}). The other slots are written separately: never give away, hint at or presuppose their answers, not even through a wrong option (a distractor must not state what another slot's right answer says). All the rules above apply (lengths, options of similar length, languages).`,
      },
    ],
    schema: stepSchema,
    maxTokens: 2_500 + 2_000 * indices.length,
    ...CALL,
  });
  prep.usage.push(usage);
  if (!rejected) {
    prep.writing ??= { usd: 0, items: 0 };
    prep.writing.usd += estimateCostUsd([usage]);
    prep.writing.items += indices.length;
  }
  const keys = new Set(prep.objectives?.map((o) => o.key));
  return slots.map((slot, k) => {
    const it = data.items?.[k];
    if (!it) return null;
    const item = { ...it, objective_key: slot.objective_key, is_spaced_review: false };
    return item.type === slot.type && isWellFormed(item, keys) ? item : null;
  });
}

async function write(r: Run): Promise<Outcome> {
  const { prep } = r;
  const pending = prep.slots.map((s, i) => ({ s, i })).filter(({ s }) => !s.item && s.writeTries < MAX_WRITE);
  for (const { s } of pending) s.writeTries++;
  const review = prep.review && !prep.review.done && prep.review.tries < MAX_REVIEW ? prep.review : null;
  if (review) review.tries++;
  await r.save();

  // Chunks of two slots of the same objective when possible.
  const chunks: number[][] = [];
  for (const { i } of pending) {
    const open = chunks.find((c) => c.length < WRITE_CHUNK && prep.slots[c[0]].objective_key === prep.slots[i].objective_key && prep.slots[c[0]].writeTries === prep.slots[i].writeTries);
    if (open) open.push(i);
    else chunks.push([i]);
  }

  await Promise.all([
    ...chunks.map(async (c) => {
      try {
        const items = await writeSlots(r, c, prep.slots[c[0]].writeTries);
        items.forEach((it, k) => {
          if (it) prep.slots[c[k]].item = it;
          else note(prep, `rédaction question ${c[k] + 1}`, "réponse incomplète");
        });
      } catch (e) {
        note(prep, `rédaction questions ${c.map((i) => i + 1).join(", ")} (essai ${prep.slots[c[0]].writeTries})`, e);
      }
    }),
    review &&
      (async () => {
        try {
          const lessonText = await earlierLessonText(r.admin, [...new Set(review.targets.map((t) => t.session_id))]);
          const out = await generateReviewItems(r.ctx, review.targets, review.count, r.opts.language, lessonText, {
            teacherLanguage: r.opts.teacherLanguage,
            model: modelFor(review.tries),
            ...CALL,
          });
          prep.usage.push(...out.usage);
          review.items = out.items;
          review.problems = out.problems;
          review.done = true;
        } catch (e) {
          note(prep, `révision ciblée (essai ${review.tries})`, e);
          if (review.tries >= MAX_REVIEW) {
            review.done = true;
            review.problems = ["Les questions de révision n'ont pas pu être rédigées."];
          }
        }
      })(),
  ]);

  const waiting = prep.slots.some((s) => !s.item && s.writeTries < MAX_WRITE) || (prep.review && !prep.review.done);
  if (waiting) return "next";
  // Slots that could not be written are left out: the quiz goes out shorter rather than not at all.
  prep.slots = prep.slots.filter((s) => s.item);
  if (!prep.slots.length) return fail(r, teacherDict(r.opts.teacherLanguage).prep.noItems);
  prep.phase = "check";
  return "next";
}

// ---------------------------------------------------------------- check

async function verify(r: Run): Promise<Outcome> {
  const { prep } = r;
  const todo = prep.slots.map((s, i) => ({ s, i })).filter(({ s }) => !s.verdict);
  for (const { s } of todo) s.checkTries++;
  await r.save();
  const items = prep.slots.map((s) => s.item!);
  const chunks: number[][] = [];
  for (let k = 0; k < todo.length; k += CHECK_CHUNK) chunks.push(todo.slice(k, k + CHECK_CHUNK).map((t) => t.i));

  await Promise.all(
    chunks.map(async (only) => {
      const tries = prep.slots[only[0]].checkTries;
      try {
        const verdicts = await check(r.ctx, items, prep.usage, r.opts.language, {
          teacherLanguage: r.opts.teacherLanguage,
          only,
          model: tries <= 2 ? MODELS.fast : MODELS.design,
          ...CALL,
        });
        for (const v of verdicts) {
          if ("missing" in v && v.missing) {
            // The checker skipped it: ask again (stronger model from the 3rd try), never rewrite or
            // drop a question nobody judged. Still nothing after MAX_CHECK: kept, flagged unverified.
            note(prep, `vérification question ${v.index + 1} (essai ${tries})`, new Error("pas de verdict"));
            if (tries >= MAX_CHECK) prep.slots[v.index].verdict = { ok: false, problem: "Vérification automatique impossible.", unverified: true };
            continue;
          }
          prep.slots[v.index].verdict = {
            ok: v.ok,
            problem: v.problem,
            ...(!v.ok && v.rule === 7 ? { form: true } : {}),
            ...(!v.ok && v.rule === 6 ? { independence: true } : {}),
          };
        }
      } catch (e) {
        note(prep, `vérification questions ${only.map((i) => i + 1).join(", ")} (essai ${tries})`, e);
        if (tries >= MAX_CHECK) {
          for (const i of only) prep.slots[i].verdict = { ok: false, problem: "Vérification automatique impossible.", unverified: true };
        }
      }
    }),
  );

  if (prep.slots.some((s) => !s.verdict)) return "next";
  prep.phase = prep.slots.some(needsFix) ? "fix" : "finish";
  return "next";
}

const needsFix = (s: Slot) => s.verdict && !s.verdict.ok && !s.verdict.unverified && s.rewrites < MAX_REWRITES && s.fixTries < MAX_FIX;

// ---------------------------------------------------------------- fix

async function fix(r: Run): Promise<Outcome> {
  const { prep } = r;
  const todo = prep.slots.map((s, i) => ({ s, i })).filter(({ s }) => needsFix(s));
  for (const { s } of todo) s.fixTries++;
  await r.save();
  await Promise.all(
    todo.map(async ({ s, i }) => {
      try {
        const [item] = await writeSlots(r, [i], s.fixTries, { item: s.item!, problem: s.verdict?.problem ?? "unspecified" });
        if (!item) throw new Error("réponse incomplète");
        s.item = item;
        s.reused = undefined;
        s.rewrites++;
        s.verdict = undefined;
        s.checkTries = 0;
      } catch (e) {
        note(prep, `correction question ${i + 1} (essai ${s.fixTries})`, e);
      }
    }),
  );
  if (prep.slots.some(needsFix)) return "next";
  prep.phase = prep.slots.some((s) => !s.verdict) ? "check" : "finish";
  return "next";
}

// ---------------------------------------------------------------- finish

async function finish(r: Run): Promise<Outcome> {
  const { prep, admin, sessionId } = r;
  prep.tries.finish++;
  try {
    const errors = prep.errors ?? [];
    // Drop what still fails on substance, but keep a usable quiz (at least 4 items). A question
    // still refused only for its form (rule 7) after the rewrites is kept, flagged for the
    // teacher (checker_passed false, so never in the bank): a slightly visible key costs less
    // than a missing question, an objective left untested or no open question.
    const passCount = prep.slots.filter((s) => s.verdict?.ok).length;
    const minItems = Math.min(4, prep.slots.length);
    const firstPass = prep.slots.filter((s) => s.verdict?.ok || s.verdict?.form || passCount < minItems);
    // Rule 6 fails the later of two items, and open questions come last: in the 8A stress test it
    // dropped a quiz's only open question. The class keeps it, flagged, when independence is the only complaint.
    const rescued = openQuestionToKeep(prep.slots, firstPass);
    const kept = prep.slots.filter((s) => firstPass.includes(s) || s === rescued);
    const dropped = prep.slots.length - kept.length;
    const droppedDetail = prep.slots
      .filter((s) => !kept.includes(s))
      .map((s) => ({ objective_key: s.objective_key, type: s.type, prompt: s.item?.prompt, problem: s.verdict?.problem, rewrites: s.rewrites }));
    const items = kept.map((s) => ({
      ...keepKnownErrors(shuffleOptions(s.item!), errors),
      checker_passed: Boolean(s.verdict?.ok),
      checker_note: s.verdict?.ok ? null : (s.verdict?.problem ?? null),
      bank_source_id: s.reused ?? null,
    }));
    const reused = items.filter((it) => it.bank_source_id).length;

    // Idempotent: a finish cut halfway is redone from scratch.
    await admin.from("items").delete().eq("session_id", sessionId);
    const review = prep.review?.items ?? [];
    const { error: itemsError } = await admin.from("items").insert([
      ...items.map((it, i) => ({
        session_id: sessionId,
        position: i + 1,
        objective_key: it.objective_key,
        type: it.type,
        prompt: it.prompt,
        options: it.type === "mcq" ? (it.options as Json) : null,
        correct_option: it.type === "mcq" ? (it.correct_option ?? null) : null,
        rubric: it.type === "short" ? ((it.rubric ?? null) as Json) : null,
        misconceptions: (it.misconceptions ?? []) as NonNullable<Json>,
        source_slides: it.source_slides,
        is_spaced_review: false,
        explanation: it.explanation,
        checker_passed: it.checker_passed,
        checker_note: it.checker_note,
        bank_source_id: it.bank_source_id,
      })),
      // Review questions come after today's, in addition to them.
      ...review.map((it, i) => ({
        session_id: sessionId,
        position: items.length + i + 1,
        objective_key: it.objective_key,
        type: it.type,
        prompt: it.prompt,
        options: it.options as Json,
        correct_option: it.correct_option ?? null,
        rubric: null,
        misconceptions: (it.misconceptions ?? []) as NonNullable<Json>,
        source_slides: [],
        is_spaced_review: true,
        review_of: { session_id: it.target.session_id, error_key: it.target.error_key } as Json,
        explanation: it.explanation,
        checker_passed: it.checker_passed,
      })),
    ]);
    if (itemsError) throw new Error(itemsError.message);

    const generation = {
      ms: Date.now() - Date.parse(prep.started_at),
      has_pdf: r.ctx.hasPdf,
      unseen_slides: r.ctx.unseenSlides.length ? r.ctx.unseenSlides : undefined,
      dropped_items: dropped,
      rewritten_items: kept.filter((s) => s.rewrites > 0).length,
      dropped_detail: droppedDetail.length ? droppedDetail : undefined,
      planned_items: r.opts.count,
      review: prep.review ? { requested: prep.review.count, kept: review.length, problems: prep.review.problems } : null,
      // Question bank: offered to the plan, kept in the quiz, and the writing cost avoided (estimated
      // from this quiz's own writing calls; the checker still reads every question).
      bank: prep.bank
        ? {
            offered: prep.bank.offered,
            reused,
            saved_usd: prep.writing?.items ? Number(((prep.writing.usd / prep.writing.items) * reused).toFixed(4)) : null,
          }
        : null,
      cost_usd: Number(estimateCostUsd(prep.usage).toFixed(4)),
      calls: prep.usage,
      phases: prep.phases,
      retries: prep.log.length ? prep.log : undefined,
    };
    // Join code: 6 digits, unique among sessions students can still join.
    for (let attempt = 0; ; attempt++) {
      const { error } = await admin
        .from("sessions")
        .update({
          status: "ready",
          join_code: String(randomInt(100000, 1000000)),
          objectives: prep.objectives as NonNullable<Json>,
          errors: errors as NonNullable<Json>,
          generation: generation as unknown as NonNullable<Json>,
          error: null,
        })
        .eq("id", sessionId)
        .eq("status", "generating");
      if (!error) break;
      if (error.code !== "23505" || attempt >= 5) throw new Error(error.message);
    }
    return "ready";
  } catch (e) {
    note(prep, `mise en ligne (essai ${prep.tries.finish})`, e);
    if (prep.tries.finish >= MAX_FINISH) return fail(r, teacherDict(r.opts.teacherLanguage).prep.saveFailed);
    return "next";
  }
}

/** After a failure, start again from the step that failed (what was done is kept). */
export function resumePrep(prep: PrepState): PrepState {
  if (!prep.slots.length) return { ...prep, phase: "plan", tries: { plan: 0, finish: 0 } };
  return {
    ...prep,
    tries: { plan: prep.phase === "plan" ? 0 : prep.tries.plan, finish: 0 },
    slots: prep.slots.map((s) => ({ ...s, writeTries: s.item ? s.writeTries : 0 })),
  };
}

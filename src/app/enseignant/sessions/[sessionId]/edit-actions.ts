"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertBudget } from "@/lib/ai/budget";
import type { Usage } from "@/lib/ai/client";
import { estimateCostUsd } from "@/lib/ai/cost";
import { buildLessonContext } from "@/lib/ai/lesson-context";
import { check, isWellFormed, itemSchema, shuffleOptions, type GeneratedItem, type QuizError, type QuizOptions } from "@/lib/ai/quiz";
import { proposalSchema, proposeChanges, regenerateItem, toGenerated, toRow, type Proposal } from "@/lib/ai/quiz-edit";
import type { Json, Tables } from "@/lib/supabase/database.types";
import type { TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { logItemEdit } from "@/lib/feedback-log";

type Objective = { key: string; label: string };
export type EditResult = { ok: true; message?: string } | { ok: false; error: string };

/**
 * Load a quiz the teacher owns, only while it can still be edited: once
 * launched, students are answering it and changes would corrupt results.
 */
/** AI actions stop once the teacher's monthly budget is used up. */
async function checkBudget() {
  const { supabase, user, t } = await requireTeacher();
  await assertBudget(supabase, user.id, t.common.budgetExhausted);
}

async function editableSession(sessionId: string) {
  const { supabase, t, lang } = await requireTeacher();
  const { data: session } = await supabase
    .from("sessions")
    .select("id, status, unit_id, slide_from, slide_to, voice_note, settings, objectives, errors, generation, items(*)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session) throw new Error(t.common.quizNotFound);
  if (session.status !== "ready" && session.status !== "draft") {
    throw new Error(t.editor.launched);
  }
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const objectives = (session.objectives as Objective[]) ?? [];
  const errors = (session.errors as QuizError[] | null) ?? [];
  const st = (session.settings ?? {}) as { language?: string; difficulty?: QuizOptions["difficulty"]; item_count?: number; short_items?: number; document_ids?: string[]; teacher_language?: string };
  const opts: QuizOptions = {
    // Teacher-facing text (misconceptions, rubric) in the language the quiz was prepared in.
    teacherLanguage: st.teacher_language ?? lang,
    language: st.language ?? "fr",
    difficulty: st.difficulty ?? "standard",
    itemCount: items.length,
    shortItems: items.filter((i) => i.type === "short").length,
  };
  const context = () =>
    buildLessonContext(supabase, {
      unitId: session.unit_id,
      from: session.slide_from,
      to: session.slide_to,
      teacherNote: session.voice_note,
      documentIds: st.document_ids ?? [],
    });
  return { supabase, session, items, objectives, errors, opts, context, t };
}

async function wrap(sessionId: string, fn: () => Promise<EditResult>): Promise<EditResult> {
  try {
    const result = await fn();
    revalidatePath(`/enseignant/sessions/${sessionId}`);
    return result;
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : (await requireTeacher()).t.common.failed };
  }
}

/** Whether a save changed what students will see or what the teacher reads about the question. */
function contentChanged(before: Tables<"items">, row: ReturnType<typeof toRow>) {
  const pick = (x: Pick<Tables<"items">, "type" | "objective_key" | "prompt" | "options" | "correct_option" | "rubric" | "explanation" | "misconceptions">) =>
    canonical([x.type, x.objective_key, x.prompt, x.options, x.correct_option, x.rubric, x.explanation ?? "", x.misconceptions]);
  return pick(before) !== pick(row);
}

/** JSON with sorted keys: jsonb does not keep the key order it was given. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Renumber positions 1..n after an insertion or deletion. */
async function renumber(supabase: Awaited<ReturnType<typeof editableSession>>["supabase"], sessionId: string) {
  const { data } = await supabase.from("items").select("id, position").eq("session_id", sessionId).order("position");
  const rows = data ?? [];
  // Two passes avoid colliding with the (session_id, position) unique key.
  for (const [i, r] of rows.entries()) await supabase.from("items").update({ position: 1000 + i }).eq("id", r.id);
  for (const [i, r] of rows.entries()) await supabase.from("items").update({ position: i + 1 }).eq("id", r.id);
}

async function logUsage(
  supabase: Awaited<ReturnType<typeof editableSession>>["supabase"],
  session: { id: string; generation: Json },
  usage: Usage[],
) {
  const gen = (session.generation ?? {}) as { edits_cost_usd?: number };
  await supabase
    .from("sessions")
    .update({ generation: { ...gen, edits_cost_usd: Number(((gen.edits_cost_usd ?? 0) + estimateCostUsd(usage)).toFixed(4)) } as NonNullable<Json> })
    .eq("id", session.id);
}

// ---------------------------------------------------------------- manual edits

const editableItem = itemSchema.extend({
  is_spaced_review: z.boolean().default(false),
  // Teacher edits keep the distractor's error key when there is one.
  misconceptions: z
    .array(z.object({ option: z.number().int(), misconception: z.string(), error_key: z.string().default("") }))
    .optional(),
});

function validate(item: GeneratedItem, objectives: Objective[], t: TeacherDict) {
  if (!isWellFormed(item, new Set(objectives.map((o) => o.key)))) {
    return item.type === "mcq"
      ? t.editor.mcqIncomplete
      : t.editor.shortIncomplete;
  }
  return null;
}

export async function saveItem(sessionId: string, itemId: string | null, input: unknown): Promise<EditResult> {
  return wrap(sessionId, async () => {
    const { supabase, items, objectives, t } = await editableSession(sessionId);
    const parsed = editableItem.safeParse(input);
    if (!parsed.success) return { ok: false, error: t.editor.incomplete };
    const problem = validate(parsed.data, objectives, t);
    if (problem) return { ok: false, error: problem };

    // A teacher edit is not verified until the checker runs again.
    const row = { ...toRow(parsed.data), checker_passed: null, checker_note: null, excluded: false, exclusion_reason: null };
    if (itemId) {
      const before = items.find((i) => i.id === itemId);
      const { error } = await supabase.from("items").update(row).eq("id", itemId).eq("session_id", sessionId);
      if (error) throw new Error(error.message);
      // Implicit feedback: the teacher changed what the AI wrote.
      if (before && contentChanged(before, row)) await logItemEdit(supabase, sessionId, before, "manual");
    } else {
      const { error } = await supabase
        .from("items")
        .insert({ ...row, teacher_written: true, session_id: sessionId, position: (items.at(-1)?.position ?? 0) + 1 });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });
}

export async function deleteItem(sessionId: string, itemId: string): Promise<EditResult> {
  return wrap(sessionId, async () => {
    const { supabase, items, t } = await editableSession(sessionId);
    if (items.length <= 1) return { ok: false, error: t.editor.keepOne };
    const { error } = await supabase.from("items").delete().eq("id", itemId).eq("session_id", sessionId);
    if (error) throw new Error(error.message);
    const before = items.find((i) => i.id === itemId);
    if (before) await logItemEdit(supabase, sessionId, before, "deleted");
    await renumber(supabase, sessionId);
    return { ok: true };
  });
}

export async function moveItem(sessionId: string, itemId: string, direction: -1 | 1): Promise<EditResult> {
  return wrap(sessionId, async () => {
    const { supabase, items } = await editableSession(sessionId);
    const i = items.findIndex((x) => x.id === itemId);
    const j = i + direction;
    if (i < 0 || j < 0 || j >= items.length) return { ok: true };
    await supabase.from("items").update({ position: 999 }).eq("id", items[i].id);
    await supabase.from("items").update({ position: items[i].position }).eq("id", items[j].id);
    await supabase.from("items").update({ position: items[j].position }).eq("id", items[i].id);
    return { ok: true };
  });
}

// ---------------------------------------------------------------- AI-assisted

/** Run the checker on every item not verified since its last change. */
export async function verifyItems(sessionId: string): Promise<EditResult> {
  return wrap(sessionId, async () => {
    await checkBudget();
    const { supabase, session, items, opts, context, t } = await editableSession(sessionId);
    const pending = items.filter((i) => i.checker_passed === null);
    if (!pending.length) return { ok: true, message: t.editor.nothingToCheck };
    const usage: Usage[] = [];
    const verdicts = await check(await context(), pending.map(toGenerated), usage, opts.language, { teacherLanguage: opts.teacherLanguage });
    for (const [k, it] of pending.entries()) {
      const v = verdicts[k];
      await supabase.from("items").update({ checker_passed: v.ok, checker_note: v.ok ? null : (v.problem ?? null) }).eq("id", it.id);
    }
    await logUsage(supabase, session, usage);
    const failed = verdicts.filter((v) => !v.ok).length;
    return { ok: true, message: failed ? t.editor.flagged(failed) : t.editor.allValid };
  });
}

export async function regenerateOne(sessionId: string, itemId: string, instruction?: string): Promise<EditResult> {
  return wrap(sessionId, async () => {
    await checkBudget();
    const { supabase, session, items, objectives, errors, opts, context, t } = await editableSession(sessionId);
    const index = items.findIndex((i) => i.id === itemId);
    if (index < 0) return { ok: false, error: t.editor.notFound };
    const ctx = await context();
    const usage: Usage[] = [];
    const { item, usage: u } = await regenerateItem(ctx, opts, objectives, errors, items.map(toGenerated), index, instruction?.slice(0, 1000));
    usage.push(u);
    if (validate(item, objectives, t)) throw new Error(t.editor.newIncomplete);
    const [verdict] = await check(ctx, [item], usage, opts.language, { teacherLanguage: opts.teacherLanguage });
    await supabase
      .from("items")
      .update({ ...toRow(shuffleOptions(item)), checker_passed: verdict.ok, checker_note: verdict.ok ? null : (verdict.problem ?? null) })
      .eq("id", itemId);
    await logItemEdit(supabase, sessionId, items[index], "regenerated", instruction);
    await logUsage(supabase, session, usage);
    return { ok: true, message: verdict.ok ? t.editor.regenerated : t.editor.regeneratedFlagged };
  });
}

export type ProposalResult = { ok: true; proposal: Proposal } | { ok: false; error: string };

export async function askForChanges(sessionId: string, instruction: string): Promise<ProposalResult> {
  if (!instruction.trim()) return { ok: false, error: (await requireTeacher()).t.editor.writeInstruction };
  try {
    await checkBudget();
    const { supabase, session, items, objectives, errors, opts, context } = await editableSession(sessionId);
    const { proposal, usage } = await proposeChanges(await context(), opts, objectives, errors, items.map(toGenerated), instruction.slice(0, 2000));
    await logUsage(supabase, session, [usage]);
    return { ok: true, proposal };
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : (await requireTeacher()).t.common.failed };
  }
}

/** Apply a proposal the teacher accepted, then verify the changed items. */
export async function applyProposal(sessionId: string, input: unknown): Promise<EditResult> {
  return wrap(sessionId, async () => {
    await checkBudget();
    const { supabase, session, items, objectives, opts, context, t } = await editableSession(sessionId);
    const parsed = proposalSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: t.editor.badProposal };
    const touched: string[] = [];
    let next = (items.at(-1)?.position ?? 0) + 1;

    for (const c of parsed.data.changes) {
      const target = c.position ? items[c.position - 1] : undefined;
      if (c.action === "remove" && target) {
        await supabase.from("items").delete().eq("id", target.id);
        await logItemEdit(supabase, sessionId, target, "deleted");
        continue;
      }
      if (!c.item || validate(c.item, objectives, t)) continue;
      const row = { ...toRow(shuffleOptions(c.item)), checker_passed: null, checker_note: null };
      if (c.action === "update" && target) {
        await supabase.from("items").update(row).eq("id", target.id);
        touched.push(target.id);
        await logItemEdit(supabase, sessionId, target, "request");
      } else if (c.action === "add") {
        const { data } = await supabase.from("items").insert({ ...row, session_id: sessionId, position: next++ }).select("id").single();
        if (data) touched.push(data.id);
      }
    }
    await renumber(supabase, sessionId);

    // Verify what changed.
    const { data: changed } = await supabase.from("items").select("*").in("id", touched);
    if (changed?.length) {
      const usage: Usage[] = [];
      const verdicts = await check(await context(), changed.map(toGenerated), usage, opts.language, { teacherLanguage: opts.teacherLanguage });
      for (const [k, it] of changed.entries()) {
        await supabase.from("items").update({ checker_passed: verdicts[k].ok, checker_note: verdicts[k].ok ? null : (verdicts[k].problem ?? null) }).eq("id", it.id);
      }
      await logUsage(supabase, session, usage);
    }
    return { ok: true, message: t.editor.applied };
  });
}

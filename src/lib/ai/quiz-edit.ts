import "server-only";
import { z } from "zod";
import type { Json, Tables } from "@/lib/supabase/database.types";
import { generateObject, itemBudget, type Usage } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";
import { generationSystem, itemSchema, keepKnownErrors, type GeneratedItem, type QuizError, type QuizOptions } from "./quiz";

type Objective = { key: string; label: string };
type Item = Tables<"items">;

/** DB row → the item shape the model reads and writes. */
export function toGenerated(it: Item): GeneratedItem {
  return {
    objective_key: it.objective_key,
    type: it.type,
    prompt: it.prompt,
    options: (it.options as string[] | null) ?? undefined,
    correct_option: it.correct_option ?? undefined,
    misconceptions: ((it.misconceptions as { option: number; misconception: string; error_key?: string }[] | null) ?? undefined)?.map((m) => ({
      ...m,
      error_key: m.error_key ?? "",
    })),
    rubric: (it.rubric as GeneratedItem["rubric"]) ?? undefined,
    explanation: it.explanation ?? "",
    source_slides: it.source_slides,
    is_spaced_review: it.is_spaced_review,
  };
}

/** The item shape → DB columns. */
export function toRow(it: GeneratedItem) {
  return {
    objective_key: it.objective_key,
    type: it.type,
    prompt: it.prompt,
    options: it.type === "mcq" ? ((it.options ?? []) as Json) : null,
    correct_option: it.type === "mcq" ? (it.correct_option ?? 0) : null,
    rubric: it.type === "short" ? ((it.rubric ?? null) as Json) : null,
    misconceptions: (it.type === "mcq" ? (it.misconceptions ?? []) : []) as NonNullable<Json>,
    source_slides: it.source_slides,
    is_spaced_review: it.is_spaced_review,
    explanation: it.explanation,
  };
}

function listing(objectives: Objective[], errors: QuizError[], items: GeneratedItem[]) {
  return `Objectives: ${JSON.stringify(objectives)}\n\nError catalogue (use these error_key values for wrong options; use "" if none fits): ${JSON.stringify(errors)}\n\nCurrent items (position: item):\n${items
    .map((it, i) => `${i + 1}: ${JSON.stringify(it)}`)
    .join("\n")}`;
}

// ---------------------------------------------------------------- one item

const oneItemSchema = z.object({ item: itemSchema });

/** Rewrite one item, same objective and type unless the instruction says otherwise. */
export async function regenerateItem(
  ctx: LessonContext,
  opts: QuizOptions,
  objectives: Objective[],
  errors: QuizError[],
  items: GeneratedItem[],
  index: number,
  instruction: string | undefined,
): Promise<{ item: GeneratedItem; usage: Usage }> {
  const target = items[index];
  const { data, usage } = await generateObject({
    model: MODELS.design,
    system: generationSystem({ ...opts, count: 1, shortCount: target.type === "short" ? 1 : 0 }, ctx.gradeLevel, false),
    content: [
      ...ctx.blocks,
      {
        type: "text",
        text: `${listing(objectives, errors, items)}

Rewrite item ${index + 1} only. Keep objective "${target.objective_key}" and type "${target.type}" unless the teacher's request says otherwise; do not duplicate another item.
${instruction?.trim() ? `Teacher's request: ${instruction.trim()}` : "No specific request: write a better, different item for the same objective."}
Return a single item.`,
      },
    ],
    schema: oneItemSchema,
    maxTokens: itemBudget(1),
  });
  return { item: keepKnownErrors(data.item, errors), usage };
}

// ---------------------------------------------------------------- whole-quiz instruction

export const proposalSchema = z.object({
  summary: z.string().describe("One or two sentences, in the teacher's language, telling the teacher what you changed."),
  changes: z.array(
    z.object({
      action: z.enum(["update", "add", "remove"]),
      position: z.number().int().optional().describe("update/remove: 1-based position of the existing item."),
      item: itemSchema.optional().describe("update/add: the complete new item."),
    }),
  ),
});

export type Proposal = z.infer<typeof proposalSchema>;

/**
 * The teacher describes a change in plain words ("make Q3 easier", "add a
 * question on the map"); the model proposes concrete item changes that the
 * teacher then accepts or rejects. Nothing is saved here.
 */
export async function proposeChanges(
  ctx: LessonContext,
  opts: QuizOptions,
  objectives: Objective[],
  errors: QuizError[],
  items: GeneratedItem[],
  instruction: string,
): Promise<{ proposal: Proposal; usage: Usage }> {
  const { data, usage } = await generateObject({
    model: MODELS.design,
    system: `${generationSystem({ ...opts, count: items.length, shortCount: items.filter((i) => i.type === "short").length }, ctx.gradeLevel, false)}

You are now EDITING an existing exit ticket at the teacher's request. Change only what the request asks for; leave every other item untouched (do not list it). Use the existing objective keys and error keys. A new or changed item must not give away the answer of another item. Every new or updated item follows all the rules above.`,
    content: [
      ...ctx.blocks,
      { type: "text", text: `${listing(objectives, errors, items)}\n\nTeacher's request: ${instruction.trim()}` },
    ],
    schema: proposalSchema,
    maxTokens: itemBudget(items.length),
  });
  return {
    proposal: { ...data, changes: data.changes.map((c) => (c.item ? { ...c, item: keepKnownErrors(c.item, errors) } : c)) },
    usage,
  };
}

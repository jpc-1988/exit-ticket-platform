"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { estimateCostUsd } from "@/lib/ai/cost";
import { buildLessonContext, MAX_SLIDES_PER_LESSON } from "@/lib/ai/lesson-context";
import { generateQuiz } from "@/lib/ai/quiz";
import { isLanguage } from "@/lib/i18n/languages";
import type { Json } from "@/lib/supabase/database.types";
import { requireTeacher } from "@/lib/teacher";

export type PrepareState = { error?: string };

const schema = z.object({
  unitId: z.uuid(),
  from: z.coerce.number().int().min(1),
  to: z.coerce.number().int().min(1),
  note: z.string().max(2000).optional(),
  // Per-quiz overrides of the class settings.
  language: z.string().regex(/^[a-z]{2}$/),
  minutes: z.coerce.number().int().min(1).max(30),
  itemCount: z.coerce.number().int().min(3).max(20),
  shortItems: z.coerce.number().int().min(0).max(5),
  difficulty: z.enum(["accessible", "standard", "exigeant"]),
});

/**
 * Generate the exit ticket for a slide range: lesson context (PDF pages +
 * text) → items → second-model check → fixes. Ends with a "ready" session
 * and a join code. No teacher review step (see CLAUDE.md).
 */
export async function prepareQuiz(sectionId: string, _: PrepareState, formData: FormData): Promise<PrepareState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Formulaire incomplet." };
  const { unitId, from, to, note } = parsed.data;
  const documentIds = formData.getAll("documentIds").map(String).filter((id) => z.uuid().safeParse(id).success);
  if (!isLanguage(parsed.data.language)) return { error: "Langue non prise en charge." };
  if (parsed.data.shortItems > parsed.data.itemCount) return { error: "Plus de questions ouvertes que de questions au total." };
  if (to < from) return { error: "La dernière diapositive doit suivre la première." };
  if (to - from + 1 > MAX_SLIDES_PER_LESSON) {
    return { error: `${MAX_SLIDES_PER_LESSON} diapositives maximum par quiz.` };
  }

  const { supabase } = await requireTeacher();
  const { data: section } = await supabase
    .from("sections")
    .select("id")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) return { error: "Classe introuvable." };
  const settings = {
    language: parsed.data.language,
    item_count: parsed.data.itemCount,
    short_items: parsed.data.shortItems,
    difficulty: parsed.data.difficulty,
    minutes: parsed.data.minutes,
    document_ids: documentIds,
  };

  const { data: session, error: insertError } = await supabase
    .from("sessions")
    .insert({
      section_id: sectionId,
      unit_id: unitId,
      slide_from: from,
      slide_to: to,
      voice_note: note?.trim() || null,
      status: "generating",
      duration_seconds: settings.minutes * 60,
      settings: settings as Json,
    })
    .select("id")
    .single();
  if (insertError) return { error: insertError.message };

  const started = Date.now();
  try {
    const ctx = await buildLessonContext(supabase, { unitId, from, to, teacherNote: note, documentIds });
    const quiz = await generateQuiz(ctx, {
      itemCount: settings.item_count,
      shortItems: settings.short_items,
      difficulty: settings.difficulty,
      language: settings.language,
    });

    const { error: itemsError } = await supabase.from("items").insert(
      quiz.items.map((it, i) => ({
        session_id: session.id,
        position: i + 1,
        objective_key: it.objective_key,
        type: it.type,
        prompt: it.prompt,
        options: it.type === "mcq" ? (it.options as Json) : null,
        correct_option: it.type === "mcq" ? it.correct_option : null,
        rubric: it.type === "short" ? (it.rubric as Json) : null,
        misconceptions: (it.misconceptions ?? []) as Json,
        source_slides: it.source_slides,
        is_spaced_review: it.is_spaced_review,
        explanation: it.explanation,
        checker_passed: it.checker_passed,
        checker_note: it.checker_note ?? null,
      })),
    );
    if (itemsError) throw new Error(itemsError.message);

    const generation = {
      ms: Date.now() - started,
      has_pdf: ctx.hasPdf,
      dropped_items: quiz.dropped,
      cost_usd: Number(estimateCostUsd(quiz.usage).toFixed(4)),
      calls: quiz.usage,
    };

    // Join code: 6 digits, unique among sessions students can still join.
    for (let attempt = 0; ; attempt++) {
      const { error } = await supabase
        .from("sessions")
        .update({
          status: "ready",
          join_code: String(randomInt(100000, 1000000)),
          objectives: quiz.objectives as Json,
          errors: quiz.errors as Json,
          generation: generation as Json,
        })
        .eq("id", session.id);
      if (!error) break;
      if (error.code !== "23505" || attempt >= 5) throw new Error(error.message);
    }
  } catch (e) {
    console.error(e);
    const message = e instanceof Error ? e.message : "Échec de la génération.";
    await supabase
      .from("sessions")
      .update({ status: "failed", error: message, generation: { ms: Date.now() - started } as Json })
      .eq("id", session.id);
    revalidatePath(`/enseignant/classes/${sectionId}`);
    return { error: `La génération a échoué : ${message}` };
  }

  redirect(`/enseignant/sessions/${session.id}`);
}

export async function deleteSession(sessionId: string, sectionId: string) {
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("sessions").delete().eq("id", sessionId);
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/classes/${sectionId}`);
  redirect(`/enseignant/classes/${sectionId}`);
}

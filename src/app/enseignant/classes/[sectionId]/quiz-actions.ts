"use server";

import { classPosition } from "@/lib/class-position";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { MAX_SLIDES_PER_LESSON } from "@/lib/ai/lesson-context";
import { monthlyBudget } from "@/lib/ai/budget";
import { initialPrep, runPreparation } from "@/lib/ai/prepare";
import { reviewCandidates } from "@/lib/review";
import { createAdminClient } from "@/lib/supabase/admin";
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
  reviewCount: z.coerce.number().int().min(0).max(3).default(0),
  // Question bank (checkboxes: present when ticked).
  bankReuse: z.literal("on").optional(),
  bankCrossClass: z.literal("on").optional(),
});

/**
 * Start preparing the exit ticket for a slide range: the session is created
 * at once (status "generating") and the page follows the steps (plan →
 * items written in parallel → check → fixes → ready with a join code).
 * No teacher review step (see CLAUDE.md).
 */
export async function prepareQuiz(sectionId: string, _: PrepareState, formData: FormData): Promise<PrepareState> {
  const { supabase, t, lang, user } = await requireTeacher();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: t.common.invalidForm };
  const budget = await monthlyBudget(supabase, user.id);
  if (budget.exhausted) return { error: t.common.budgetExhausted(budget.limit.toFixed(0)) };
  const { unitId, from, to, note } = parsed.data;
  const documentIds = formData.getAll("documentIds").map(String).filter((id) => z.uuid().safeParse(id).success);
  if (!isLanguage(parsed.data.language)) return { error: t.common.unsupportedLanguage };
  if (parsed.data.shortItems > parsed.data.itemCount) return { error: t.settings.tooManyShort };
  if (to < from) return { error: t.quizForm.rangeOrder };
  if (to - from + 1 > MAX_SLIDES_PER_LESSON) {
    return { error: t.quizForm.maxSlides(MAX_SLIDES_PER_LESSON) };
  }

  const { data: section } = await supabase
    .from("sections")
    .select("id")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) return { error: t.quizForm.classNotFound };
  // Targeted review: errors ticked by the teacher, re-read from the database (never trusted from the form).
  const ticked = new Set(formData.getAll("review").map(String));
  const reviewTargets =
    parsed.data.reviewCount > 0 && ticked.size
      ? (await reviewCandidates(supabase, sectionId)).filter((c) => ticked.has(`${c.session_id}|${encodeURIComponent(c.error_key)}`))
      : [];
  const settings = {
    language: parsed.data.language,
    item_count: parsed.data.itemCount,
    short_items: parsed.data.shortItems,
    difficulty: parsed.data.difficulty,
    minutes: parsed.data.minutes,
    document_ids: documentIds,
    // Language of everything written for the teacher (objectives, errors, notes).
    teacher_language: lang,
    review: reviewTargets.length
      ? { count: parsed.data.reviewCount, targets: reviewTargets.map((t) => ({ session_id: t.session_id, error_key: t.error_key, short: t.short })) }
      : null,
    // Question bank (lib/bank-core.ts): reuse good questions of the unit's earlier quizzes.
    bank: { reuse: parsed.data.bankReuse === "on", cross_class: parsed.data.bankCrossClass === "on" },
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
      settings: settings as NonNullable<Json>,
      generation: { prep: initialPrep(reviewTargets.length ? { count: parsed.data.reviewCount, targets: reviewTargets } : null) } as unknown as NonNullable<Json>,
    })
    .select("id")
    .single();
  if (insertError) return { error: insertError.message };

  // The preparation runs as resumable steps (lib/ai/prepare.ts): started here in the
  // background, driven by the quiz page, which shows its progress.
  after(() => runPreparation(createAdminClient(), session.id).catch((e) => console.error("[prep]", e)));
  redirect(`/enseignant/sessions/${session.id}`);
}

/** After a quiz is deleted, the class goes back to where its remaining launched quizzes left it. */
async function rewindClass(supabase: Awaited<ReturnType<typeof requireTeacher>>["supabase"], sectionId: string) {
  const { data: left } = await supabase.from("sessions").select("unit_id, slide_to, opened_at").eq("section_id", sectionId);
  const { unitId, lastSlide } = classPosition(left ?? []);
  await supabase
    .from("sections")
    .update(unitId ? { current_unit_id: unitId, last_slide_covered: lastSlide } : { last_slide_covered: 0 })
    .eq("id", sectionId);
}

export async function deleteSession(sessionId: string, sectionId: string) {
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("sessions").delete().eq("id", sessionId);
  if (error) throw new Error(error.message);
  await rewindClass(supabase, sectionId);
  revalidatePath(`/enseignant/classes/${sectionId}`);
  redirect(`/enseignant/classes/${sectionId}`);
}

/** Delete a quiz from the class list, without leaving the page. An open quiz stays (students are on it). */
export async function removeSession(sessionId: string, sectionId: string): Promise<{ ok: boolean; error?: string }> {
  const { supabase, t } = await requireTeacher();
  const { data: s } = await supabase.from("sessions").select("status").eq("id", sessionId).maybeSingle();
  if (!s) return { ok: false, error: t.common.quizNotFound };
  if (s.status === "open") return { ok: false, error: t.removeQuiz.isOpen };
  const { error } = await supabase.from("sessions").delete().eq("id", sessionId);
  if (error) return { ok: false, error: error.message };
  await rewindClass(supabase, sectionId);
  revalidatePath(`/enseignant/classes/${sectionId}`);
  return { ok: true };
}

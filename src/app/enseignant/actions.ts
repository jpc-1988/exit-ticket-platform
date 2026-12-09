"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { generateClassCode, generateInviteCode, generateLoginCode, parseRoster } from "@/lib/codes";
import { isDeleteWord, TEACHER_LANGUAGES } from "@/lib/i18n/teacher";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaff, requireTeacher } from "@/lib/teacher";

// All writes go through the RLS-bound client: a teacher can only touch their own tree.

const UNIQUE_VIOLATION = "23505";

// ---------------------------------------------------------------- courses

const courseSchema = z.object({
  name: z.string().trim().min(1).max(120),
  gradeLevel: z.coerce.number().int().min(1).max(12).optional().or(z.literal("").transform(() => undefined)),
});

export async function createCourse(formData: FormData) {
  const parsed = courseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const { supabase, user } = await requireTeacher();
  const { data, error } = await supabase
    .from("courses")
    .insert({ teacher_id: user.id, name: parsed.data.name, grade_level: parsed.data.gradeLevel ?? null })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`/enseignant/cours/${data.id}`);
}

export async function renameCourse(courseId: string, formData: FormData) {
  const name = z.string().trim().min(1).max(120).safeParse(formData.get("name"));
  if (!name.success) return;
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("courses").update({ name: name.data }).eq("id", courseId);
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/cours/${courseId}`);
}

export async function deleteCourse(courseId: string, formData: FormData) {
  if (!isDeleteWord(formData.get("confirm"))) return;
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("courses").delete().eq("id", courseId);
  if (error) throw new Error(error.message);
  redirect("/enseignant");
}

// ---------------------------------------------------------------- units

export async function createUnit(courseId: string, formData: FormData) {
  const title = z.string().trim().min(1).max(120).safeParse(formData.get("title"));
  if (!title.success) return;
  const { supabase } = await requireTeacher();
  const { count } = await supabase
    .from("units")
    .select("id", { count: "exact", head: true })
    .eq("course_id", courseId);
  const { error } = await supabase
    .from("units")
    .insert({ course_id: courseId, title: title.data, position: count ?? 0 });
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/cours/${courseId}`);
}

export async function deleteUnit(unitId: string, courseId: string) {
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("units").delete().eq("id", unitId);
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/cours/${courseId}`);
}

// ---------------------------------------------------------------- sections

export async function createSection(courseId: string, formData: FormData) {
  const name = z.string().trim().min(1).max(60).safeParse(formData.get("name"));
  if (!name.success) return;
  const { supabase, t } = await requireTeacher();

  // A new class starts with the settings of the level's latest class.
  const { data: sibling } = await supabase
    .from("sections")
    .select("language, passed_threshold, fragile_threshold, quiz_minutes, quiz_items, short_items, difficulty")
    .eq("course_id", courseId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Class codes are globally unique; retry on the rare collision.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabase
      .from("sections")
      .insert({ ...(sibling ?? {}), course_id: courseId, name: name.data, class_code: generateClassCode() })
      .select("id")
      .single();
    if (!error) redirect(`/enseignant/classes/${data.id}`);
    if (error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
  }
  throw new Error(t.level.classCodeFailed);
}

const classSettingsSchema = z
  .object({
    language: z.string().regex(/^[a-z]{2}$/),
    passedThreshold: z.coerce.number().int().min(1).max(100),
    fragileThreshold: z.coerce.number().int().min(0).max(99),
    quizMinutes: z.coerce.number().int().min(1).max(30),
    quizItems: z.coerce.number().int().min(3).max(20),
    shortItems: z.coerce.number().int().min(0).max(5),
    difficulty: z.enum(["accessible", "standard", "exigeant"]),
    reviewPractice: z.literal("on").optional(),
  })
  .refine((v) => v.fragileThreshold < v.passedThreshold, { message: "thresholds" })
  .refine((v) => v.shortItems <= v.quizItems, { message: "shortItems" });

export type SettingsState = { error?: string; saved?: boolean };

export async function updateClassSettings(
  sectionId: string,
  _: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const { supabase, t } = await requireTeacher();
  const parsed = classSettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const m = parsed.error.issues[0]?.message;
    return { error: m === "thresholds" ? t.settings.thresholdOrder : m === "shortItems" ? t.settings.tooManyShort : t.common.invalidValues };
  }
  const { isLanguage } = await import("@/lib/i18n/languages");
  if (!isLanguage(parsed.data.language)) return { error: t.common.unsupportedLanguage };
  const { error } = await supabase
    .from("sections")
    .update({
      language: parsed.data.language,
      passed_threshold: parsed.data.passedThreshold,
      fragile_threshold: parsed.data.fragileThreshold,
      quiz_minutes: parsed.data.quizMinutes,
      quiz_items: parsed.data.quizItems,
      short_items: parsed.data.shortItems,
      difficulty: parsed.data.difficulty,
      review_practice: parsed.data.reviewPractice === "on",
    })
    .eq("id", sectionId);
  if (error) return { error: error.message };
  revalidatePath(`/enseignant/classes/${sectionId}`);
  return { saved: true };
}

export async function deleteSection(sectionId: string, courseId: string, formData: FormData) {
  if (!isDeleteWord(formData.get("confirm"))) return;
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("sections").delete().eq("id", sectionId);
  if (error) throw new Error(error.message);
  redirect(`/enseignant/cours/${courseId}`);
}

// ---------------------------------------------------------------- students

export type ImportState = { error?: string; added?: number };

export async function importStudents(
  sectionId: string,
  _: ImportState,
  formData: FormData,
): Promise<ImportState> {
  const { supabase, t } = await requireTeacher();
  const rows = parseRoster(String(formData.get("roster") ?? ""));
  if (rows.length === 0) return { error: t.roster.empty };
  if (rows.length > 60) return { error: t.roster.tooMany };

  const { data: existing, error: readError } = await supabase
    .from("students")
    .select("login_code")
    .eq("section_id", sectionId);
  if (readError) return { error: readError.message };

  const used = new Set(existing.map((s) => s.login_code));
  const toInsert = rows.map((r) => {
    let code = generateLoginCode();
    while (used.has(code)) code = generateLoginCode();
    used.add(code);
    return { section_id: sectionId, first_name: r.firstName, last_initial: r.lastInitial, login_code: code };
  });

  const { error } = await supabase.from("students").insert(toInsert);
  if (error) return { error: error.message };
  revalidatePath(`/enseignant/classes/${sectionId}`);
  return { added: toInsert.length };
}

export async function removeStudent(studentId: string, sectionId: string) {
  const { supabase } = await requireTeacher();
  const { error } = await supabase.from("students").delete().eq("id", studentId);
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

export async function regenerateStudentCode(studentId: string, sectionId: string) {
  const { supabase } = await requireTeacher();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await supabase
      .from("students")
      .update({ login_code: generateLoginCode() })
      .eq("id", studentId);
    if (!error) break;
    if (error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
  }
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

/** Lift the sign-in rate limit of one of the teacher's classes (ownership checked through RLS). */
export async function unblockStudentLogin(sectionId: string) {
  const { supabase } = await requireTeacher();
  const { data: section } = await supabase.from("sections").select("class_code").eq("id", sectionId).maybeSingle();
  if (!section) return;
  const { error } = await createAdminClient().rpc("student_login_unblock", { p_class_code: section.class_code });
  if (error) throw new Error(error.message);
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

export async function resolveFlag(flagId: string, sectionId: string) {
  const { supabase } = await requireTeacher();
  await supabase.from("flags").update({ resolved_at: new Date().toISOString() }).eq("id", flagId);
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

/** « Vu avec l'élève » on a student's row: every flag in it (one per quiz). RLS keeps it to the teacher's own flags. */
export async function resolveFlags(flagIds: string[], sectionId: string) {
  const { supabase } = await requireTeacher();
  if (!flagIds.length) return;
  await supabase.from("flags").update({ resolved_at: new Date().toISOString() }).in("id", flagIds.slice(0, 50));
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

// ---------------------------------------------------------------- teacher

/** The language the teacher works in: interface and AI-written analysis. */
export async function setTeacherLanguage(formData: FormData) {
  const lang = String(formData.get("language") ?? "");
  if (!(TEACHER_LANGUAGES as readonly string[]).includes(lang)) return;
  // Also used by the learning specialist on her home page.
  const { supabase, user } = await requireStaff();
  await supabase.from("teachers").update({ language: lang }).eq("id", user.id);
  revalidatePath("/enseignant", "layout");
  revalidatePath("/specialiste", "layout");
}

// ---------------------------------------------------------------- team: invites, specialists, sharing

/** Create an invite code for a colleague (teacher) or the learning specialist. */
export async function createInvite(formData: FormData) {
  const role = formData.get("role") === "specialist" ? "specialist" : "teacher";
  const note = String(formData.get("note") ?? "").trim().slice(0, 120);
  const { supabase, user } = await requireTeacher();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await supabase.from("invites").insert({ code: generateInviteCode(), role, note, created_by: user.id });
    if (!error) break;
    if (error.code !== "23505") throw new Error(error.message);
  }
  revalidatePath("/enseignant");
}

export async function deleteInvite(code: string) {
  const { supabase } = await requireTeacher();
  await supabase.from("invites").delete().eq("code", code).is("used_by", null);
  revalidatePath("/enseignant");
}

/** Share (or stop sharing) a class with a learning specialist the teacher works with. */
export async function setSectionShare(sectionId: string, specialistId: string, shared: boolean) {
  const { supabase } = await requireTeacher();
  if (shared) await supabase.from("section_shares").upsert({ section_id: sectionId, specialist_id: specialistId });
  else await supabase.from("section_shares").delete().eq("section_id", sectionId).eq("specialist_id", specialistId);
  revalidatePath(`/enseignant/classes/${sectionId}`);
}

// ---------------------------------------------------------------- end of the school year

/**
 * Delete every student of the ticked classes with all their data (one
 * transaction in public.close_year, which also keeps anonymous statistics
 * per quiz). Only the classes' owner can do it.
 */
export async function closeYear(formData: FormData) {
  if (!isDeleteWord(formData.get("confirm"))) redirect("/enseignant/fin-annee?error=confirm");
  const sections = formData.getAll("section").map(String).filter((x) => z.uuid().safeParse(x).success);
  if (!sections.length) redirect("/enseignant/fin-annee?error=none");
  const { supabase } = await requireTeacher();
  const { data, error } = await supabase.rpc("close_year", { p_sections: sections });
  if (error) throw new Error(error.message);
  revalidatePath("/enseignant", "layout");
  revalidatePath("/specialiste", "layout");
  redirect(`/enseignant/fin-annee?done=${(data as { students?: number } | null)?.students ?? 0}`);
}

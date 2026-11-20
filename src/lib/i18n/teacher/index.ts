import { en } from "./en";
import { es } from "./es";
import { fr, type TeacherDict } from "./fr";

/*
 * Teacher-facing interface in the teacher's own language (teachers.language).
 * French is the source; English and Spanish must have the same keys (typed).
 * Student screens use the class language instead (../student.ts).
 */

export type { TeacherDict };
export const TEACHER_LANGUAGES = ["fr", "en", "es"] as const;
export type TeacherLang = (typeof TEACHER_LANGUAGES)[number];

export const TEACHER_LANGUAGE_NAMES: Record<TeacherLang, string> = { fr: "Français", en: "English", es: "Español" };

const DICTS: Record<TeacherLang, TeacherDict> = { fr, en, es };

export function teacherLang(code: string | null | undefined): TeacherLang {
  const base = (code ?? "").slice(0, 2).toLowerCase();
  return (TEACHER_LANGUAGES as readonly string[]).includes(base) ? (base as TeacherLang) : "fr";
}

export function teacherDict(lang: string | null | undefined): TeacherDict {
  return DICTS[teacherLang(lang)];
}

/** BCP-47 locale for dates and numbers. */
export function localeOf(lang: string | null | undefined) {
  return { fr: "fr-FR", en: "en-US", es: "es-ES" }[teacherLang(lang)];
}

/** Word typed to confirm a deletion, in any of the languages (accepted from all). */
export const DELETE_WORDS: Record<TeacherLang, string> = { fr: "SUPPRIMER", en: "DELETE", es: "BORRAR" };
export const isDeleteWord = (v: unknown) => typeof v === "string" && Object.values(DELETE_WORDS).includes(v.trim().toUpperCase());

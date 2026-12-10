import type { TeacherLang } from "@/lib/i18n/teacher";

/** Public home page. English unless ?lang= says otherwise (JP, Dec 2026: colleagues work in English). */
export const HOME: Record<TeacherLang, { tagline: string; student: string; teacher: string; transparency: string }> = {
  en: {
    tagline: "Check at the end of class what was understood, and help those who need it.",
    student: "I'm a student",
    teacher: "I'm a teacher",
    transparency: "How AI and data are used",
  },
  fr: {
    tagline: "Vérifier en fin de cours ce qui a été compris, et aider ceux qui en ont besoin.",
    student: "Je suis élève",
    teacher: "Je suis enseignant·e",
    transparency: "Comment l’IA et les données sont utilisées",
  },
  es: {
    tagline: "Comprobar al final de la clase qué se ha entendido y ayudar a quien lo necesite.",
    student: "Soy estudiante",
    teacher: "Soy docente",
    transparency: "Cómo se usan la IA y los datos",
  },
};

/** Link back to the home page in the same language. */
export function homeHref(lang: string) {
  return `/?lang=${lang === "fr" || lang === "es" ? lang : "en"}`;
}

/** Cookie that remembers the language picked on the public pages (no personal data). */
export const LANG_COOKIE = "et_lang";
export const PUBLIC_LANG_PAGES = ["/", "/connexion", "/eleve/connexion", "/transparence"];

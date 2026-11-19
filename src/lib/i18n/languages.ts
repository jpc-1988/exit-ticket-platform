// Languages a class can work in. Quiz and exercise content can be generated in
// any of them; the student interface is translated for those in UI_LANGUAGES
// and falls back to English otherwise.

export const LANGUAGES = [
  { code: "fr", name: "Français", english: "French" },
  { code: "en", name: "English", english: "English" },
  { code: "es", name: "Español", english: "Spanish" },
  { code: "de", name: "Deutsch", english: "German" },
  { code: "it", name: "Italiano", english: "Italian" },
  { code: "pt", name: "Português", english: "Portuguese" },
  { code: "zh", name: "中文", english: "Mandarin Chinese (simplified characters)" },
  { code: "ar", name: "العربية", english: "Arabic" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];

export const UI_LANGUAGES = ["fr", "en", "es"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

export function isLanguage(code: string): code is LanguageCode {
  return LANGUAGES.some((l) => l.code === code);
}

export function languageName(code: string) {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code;
}

/** Name of the language in English, for model prompts. */
export function languageForPrompt(code: string) {
  return LANGUAGES.find((l) => l.code === code)?.english ?? "French";
}

export function uiLanguage(code: string | null | undefined): UiLanguage {
  const base = (code ?? "").slice(0, 2).toLowerCase();
  return (UI_LANGUAGES as readonly string[]).includes(base) ? (base as UiLanguage) : "en";
}

export function isRtl(code: string) {
  return code === "ar";
}

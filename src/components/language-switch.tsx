import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES } from "@/lib/i18n/teacher";

/** fr / en / es switch for staff screens and the AI text written for them. */
export function LanguageSwitch({ action, lang, label }: { action: (formData: FormData) => Promise<void>; lang: string; label: string }) {
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <span className="text-sm text-neutral-600">{label}</span>
      <div className="flex border-2 border-ink">
        {TEACHER_LANGUAGES.map((l) => (
          <button
            key={l}
            type="submit"
            name="language"
            value={l}
            aria-pressed={l === lang}
            className={`px-3 py-1.5 text-sm ${l === lang ? "bg-ink font-semibold text-white" : "text-ink hover:bg-wash"}`}
          >
            {TEACHER_LANGUAGE_NAMES[l]}
          </button>
        ))}
      </div>
    </form>
  );
}

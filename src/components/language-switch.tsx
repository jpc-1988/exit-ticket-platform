import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES } from "@/lib/i18n/teacher";

/** fr / en / es switch for staff screens and the AI text written for them. */
export function LanguageSwitch({ action, lang, label }: { action: (formData: FormData) => Promise<void>; lang: string; label: string }) {
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <span className="text-sm text-neutral-600">{label}</span>
      <div className="flex gap-1 rounded-xl bg-white p-1">
        {TEACHER_LANGUAGES.map((l) => (
          <button
            key={l}
            type="submit"
            name="language"
            value={l}
            aria-pressed={l === lang}
            className={`rounded-lg px-3 py-1.5 text-sm ${l === lang ? "bg-blue-700 font-medium text-white" : "text-neutral-700 hover:bg-neutral-100"}`}
          >
            {TEACHER_LANGUAGE_NAMES[l]}
          </button>
        ))}
      </div>
    </form>
  );
}

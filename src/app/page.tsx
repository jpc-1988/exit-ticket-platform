import Link from "next/link";
import { Wordmark } from "@/components/wordmark";
import { cookies } from "next/headers";
import { HOME, LANG_COOKIE, homeHref } from "@/lib/i18n/home";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES, type TeacherLang } from "@/lib/i18n/teacher";

export default async function Home({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const { lang: asked } = await searchParams;
  // ?lang=, else the language last picked on this device, else English. Passed on to the sign-in and transparency pages.
  const picked = asked ?? (await cookies()).get(LANG_COOKIE)?.value ?? "";
  const lang: TeacherLang = (TEACHER_LANGUAGES as readonly string[]).includes(picked) ? (picked as TeacherLang) : "en";
  const t = HOME[lang];

  return (
    <div lang={lang} className="relative">
      <nav className="absolute top-4 right-4 flex border-2 border-ink text-sm" aria-label="Language / Langue / Idioma">
        {TEACHER_LANGUAGES.map((l) => (
          <Link
            key={l}
            href={homeHref(l)}
            hrefLang={l}
            lang={l}
            aria-current={l === lang ? "page" : undefined}
            className={`px-3 py-1.5 ${l === lang ? "bg-ink font-semibold text-white" : "text-ink hover:bg-wash"}`}
          >
            {TEACHER_LANGUAGE_NAMES[l]}
          </Link>
        ))}
      </nav>
      <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-10 px-5 pt-20 pb-10 text-center sm:py-14">
        <div>
          <h1>
            <Wordmark />
          </h1>
          <p className="mt-12 text-[17px] text-neutral-700">{t.tagline}</p>
        </div>
        <div className="flex flex-col gap-3">
          <Link
            href={`/eleve/connexion?lang=${lang}`}
            className="bg-blue-700 px-4 py-4 text-center text-lg font-bold text-white shadow-[0_3px_0_var(--color-blue-900)] hover:bg-blue-800 active:translate-y-[2px] active:shadow-none"
          >
            {t.student}
          </Link>
          <Link
            href={`/connexion?lang=${lang}`}
            className="border-2 border-ink bg-white px-4 py-4 text-center text-lg font-semibold hover:bg-wash"
          >
            {t.teacher}
          </Link>
        </div>
        <Link href={`/transparence?lang=${lang}`} className="text-sm text-blue-700 underline underline-offset-2 hover:text-blue-900">
          {t.transparency}
        </Link>
      </main>
    </div>
  );
}

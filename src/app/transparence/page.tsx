import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import Link from "next/link";
import { LANG_COOKIE, homeHref } from "@/lib/i18n/home";
import { cookies, headers } from "next/headers";
import { ANTHROPIC_SOURCES, REPO_URL, TRANSPARENCY } from "@/lib/i18n/transparency";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES, type TeacherLang } from "@/lib/i18n/teacher";

export const metadata: Metadata = { title: "Transparence · Exit Ticket" };

/** Public page for parents, colleagues and students: what the AI does and what happens to the data. */
export default async function TransparencyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const { lang: fromUrl } = await searchParams;
  const asked = fromUrl ?? (await cookies()).get(LANG_COOKIE)?.value;
  const accept = (await headers()).get("accept-language") ?? "";
  const lang: TeacherLang = (TEACHER_LANGUAGES as readonly string[]).includes(asked ?? "")
    ? (asked as TeacherLang)
    : (TEACHER_LANGUAGES.find((l) => accept.toLowerCase().startsWith(l)) ?? "fr");
  const t = TRANSPARENCY[lang];

  return (
    <main lang={lang} className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
        <Wordmark href={homeHref(lang)} />
        <nav className="flex border-2 border-ink" aria-label="Langue / Language">
          {TEACHER_LANGUAGES.map((l) => (
            <Link
              key={l}
              href={`/transparence?lang=${l}`}
              hrefLang={l}
              aria-current={l === lang ? "page" : undefined}
              className={`px-3 py-1.5 ${l === lang ? "bg-ink font-semibold text-white" : "text-ink hover:bg-wash"}`}
            >
              {TEACHER_LANGUAGE_NAMES[l]}
            </Link>
          ))}
        </nav>
      </div>

      <h1 className="mt-12 text-4xl leading-tight font-extrabold tracking-tight sm:text-5xl">{t.title}</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-neutral-700">{t.intro}</p>
      <p className="mt-2 text-sm text-neutral-500">{t.updated}</p>

      <div className="mt-12 flex flex-col gap-10">
        {t.sections.map((s) => (
          <section key={s.title} className="border-t-[3px] border-ink pt-3">
            <h2 className="text-xl font-bold">{s.title}</h2>
            <ul className="mt-4 flex flex-col gap-3 text-[15px] leading-relaxed text-neutral-800">
              {s.points.map((p) => (
                <li key={p} className="relative pl-5 before:absolute before:top-[0.6em] before:left-0 before:h-1.5 before:w-1.5 before:bg-blue-700">
                  {p}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-12 flex flex-col gap-3 border-t border-neutral-200 pt-4 text-sm text-neutral-600">
        <p>
          {t.sources}{" "}
          {ANTHROPIC_SOURCES.map((s, i) => (
            <span key={s.href}>
              {i > 0 && ", "}
              <a href={s.href} className="text-blue-700 underline underline-offset-2" rel="noopener noreferrer">
                {s.label}
              </a>
            </span>
          ))}
          .
        </p>
        <p>
          {t.code}{" "}
          <a href={REPO_URL} className="text-blue-700 underline underline-offset-2" rel="noopener noreferrer">
            github.com/jpc-1988/exit-ticket-platform
          </a>
        </p>
        <p>
          <Link href={homeHref(lang)} className="text-blue-700 underline underline-offset-2">
            {t.back}
          </Link>
        </p>
      </div>
    </main>
  );
}

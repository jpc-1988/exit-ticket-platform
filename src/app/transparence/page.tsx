import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { ANTHROPIC_SOURCES, REPO_URL, TRANSPARENCY } from "@/lib/i18n/transparency";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES, type TeacherLang } from "@/lib/i18n/teacher";

export const metadata: Metadata = { title: "Transparence · Exit Ticket" };

/** Public page for parents, colleagues and students: what the AI does and what happens to the data. */
export default async function TransparencyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const { lang: asked } = await searchParams;
  const accept = (await headers()).get("accept-language") ?? "";
  const lang: TeacherLang = (TEACHER_LANGUAGES as readonly string[]).includes(asked ?? "")
    ? (asked as TeacherLang)
    : (TEACHER_LANGUAGES.find((l) => accept.toLowerCase().startsWith(l)) ?? "fr");
  const t = TRANSPARENCY[lang];

  return (
    <main lang={lang} className="mx-auto w-full max-w-2xl px-5 py-10 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
        <Link href="/" className="font-semibold tracking-tight">
          Exit Ticket
        </Link>
        <nav className="flex gap-1 rounded-xl bg-white p-1" aria-label="Langue / Language">
          {TEACHER_LANGUAGES.map((l) => (
            <Link
              key={l}
              href={`/transparence?lang=${l}`}
              hrefLang={l}
              aria-current={l === lang ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${l === lang ? "bg-blue-700 font-medium text-white" : "text-neutral-700 hover:bg-neutral-100"}`}
            >
              {TEACHER_LANGUAGE_NAMES[l]}
            </Link>
          ))}
        </nav>
      </div>

      <h1 className="mt-10 text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">{t.title}</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-neutral-700">{t.intro}</p>
      <p className="mt-2 text-sm text-neutral-500">{t.updated}</p>

      <div className="mt-10 flex flex-col gap-5">
        {t.sections.map((s) => (
          <section key={s.title} className="rounded-2xl bg-white p-6 sm:p-7">
            <h2 className="text-xl font-semibold">{s.title}</h2>
            <ul className="mt-4 flex flex-col gap-3 text-[15px] leading-relaxed text-neutral-800">
              {s.points.map((p) => (
                <li key={p} className="relative pl-5 before:absolute before:top-[0.6em] before:left-0 before:h-1.5 before:w-1.5 before:rounded-full before:bg-blue-700/50">
                  {p}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-10 flex flex-col gap-3 text-sm text-neutral-600">
        <p>
          {t.sources}{" "}
          {ANTHROPIC_SOURCES.map((s, i) => (
            <span key={s.href}>
              {i > 0 && ", "}
              <a href={s.href} className="text-blue-800 underline underline-offset-2" rel="noopener noreferrer">
                {s.label}
              </a>
            </span>
          ))}
          .
        </p>
        <p>
          {t.code}{" "}
          <a href={REPO_URL} className="text-blue-800 underline underline-offset-2" rel="noopener noreferrer">
            github.com/jpc-1988/exit-ticket-platform
          </a>
        </p>
        <p>
          <Link href="/" className="text-blue-800 underline underline-offset-2">
            {t.back}
          </Link>
        </p>
      </div>
    </main>
  );
}

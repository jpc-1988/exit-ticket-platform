import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { LANG_COOKIE, homeHref } from "@/lib/i18n/home";
import { UI_LANGUAGES, uiLanguage } from "@/lib/i18n/languages";
import { studentDict } from "@/lib/i18n/student";
import { StudentLoginForm } from "./student-login-form";

const LABELS = { fr: "Français", en: "English", es: "Español" } as const;

/** Before sign-in the class is unknown: use ?lang=, else the language picked earlier on this device, else the browser language. */
async function pickLanguage(searchParams: Promise<{ lang?: string }>) {
  const { lang } = await searchParams;
  if (lang) return uiLanguage(lang);
  const remembered = (await cookies()).get(LANG_COOKIE)?.value;
  if (remembered) return uiLanguage(remembered);
  const accept = (await headers()).get("accept-language") ?? "";
  return uiLanguage(accept.split(",")[0]);
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const t = studentDict(await pickLanguage(searchParams));
  return { title: `${t.titleLogin} · Exit Ticket` };
}

export default async function StudentLoginPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = await pickLanguage(searchParams);
  const t = studentDict(lang);
  return (
    <main lang={lang} className="mx-auto flex w-full max-w-sm flex-col gap-8 px-5 py-10 sm:ml-[max(1.25rem,calc((100vw-64rem)/2))] sm:py-14">
      <div>
        <p className="mb-12">
          <Wordmark href={homeHref(lang)} />
        </p>
        <h1 className="text-4xl font-extrabold tracking-tight">{t.studentSpace}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {t.teacherQuestion}{" "}
          <Link href={`/connexion?lang=${lang}`} className="text-blue-700 underline underline-offset-2">
            {t.teacherLogin}
          </Link>
        </p>
      </div>
      <div className="border-t-[3px] border-ink pt-5">
        <StudentLoginForm lang={lang} />
      </div>
      <nav className="flex gap-4 text-sm text-neutral-600" aria-label="Langue / Language">
        {UI_LANGUAGES.map((l) => (
          <Link key={l} href={`/eleve/connexion?lang=${l}`} className={l === lang ? "font-semibold text-ink" : "text-blue-700 underline underline-offset-2"}>
            {LABELS[l]}
          </Link>
        ))}
      </nav>
    </main>
  );
}

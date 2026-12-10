import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { LANG_COOKIE, homeHref } from "@/lib/i18n/home";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES, teacherDict, teacherLang } from "@/lib/i18n/teacher";
import { TeacherAuthForm } from "./teacher-auth-form";

/** Before sign-in: ?lang=, else the language picked earlier on this device, else the browser language. */
async function pickLanguage(searchParams: Promise<{ lang?: string; invite?: string }>) {
  const { lang } = await searchParams;
  if (lang) return teacherLang(lang);
  const remembered = (await cookies()).get(LANG_COOKIE)?.value;
  if (remembered) return teacherLang(remembered);
  const accept = (await headers()).get("accept-language") ?? "";
  return teacherLang(accept.split(",")[0]);
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }): Promise<Metadata> {
  const t = teacherDict(await pickLanguage(searchParams));
  return { title: `${t.auth.teacherSpace} · Exit Ticket` };
}

export default async function TeacherLoginPage({ searchParams }: { searchParams: Promise<{ lang?: string; invite?: string }> }) {
  const lang = await pickLanguage(searchParams);
  const invite = ((await searchParams).invite ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const t = teacherDict(lang);
  return (
    <main lang={lang} className="mx-auto flex w-full max-w-sm flex-col gap-8 px-5 py-10 sm:ml-[max(1.25rem,calc((100vw-64rem)/2))] sm:py-14">
      <div>
        <p className="mb-12">
          <Wordmark href={homeHref(lang)} />
        </p>
        <h1 className="text-4xl font-extrabold tracking-tight">{t.auth.teacherSpace}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {t.auth.studentQuestion}{" "}
          <Link href={`/eleve/connexion?lang=${lang}`} className="text-blue-700 underline underline-offset-2">
            {t.auth.studentLogin}
          </Link>
        </p>
      </div>
      <div className="border-t-[3px] border-ink pt-5">
        <TeacherAuthForm lang={lang} invite={invite} />
      </div>
      <nav className="flex gap-4 text-sm text-neutral-600" aria-label="Langue / Language / Idioma">
        {TEACHER_LANGUAGES.map((l) => (
          <Link key={l} href={`/connexion?lang=${l}`} className={l === lang ? "font-semibold text-ink" : "text-blue-700 underline underline-offset-2"}>
            {TEACHER_LANGUAGE_NAMES[l]}
          </Link>
        ))}
      </nav>
    </main>
  );
}

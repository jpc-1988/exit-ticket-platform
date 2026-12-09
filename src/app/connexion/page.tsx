import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import { headers } from "next/headers";
import Link from "next/link";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES, teacherDict, teacherLang } from "@/lib/i18n/teacher";
import { TeacherAuthForm } from "./teacher-auth-form";

/** Before sign-in: ?lang=, else the browser language. */
async function pickLanguage(searchParams: Promise<{ lang?: string; invite?: string }>) {
  const { lang } = await searchParams;
  if (lang) return teacherLang(lang);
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
    <main lang={lang} className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-5 py-10">
      <div>
        <p className="mb-6">
          <Wordmark href="/" />
        </p>
        <h1 className="text-[28px] font-semibold">{t.auth.teacherSpace}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {t.auth.studentQuestion}{" "}
          <Link href={`/eleve/connexion?lang=${lang}`} className="underline">
            {t.auth.studentLogin}
          </Link>
        </p>
      </div>
      <div className="rounded-2xl bg-white p-6">
        <TeacherAuthForm lang={lang} invite={invite} />
      </div>
      <nav className="flex gap-3 text-xs text-neutral-500" aria-label="Langue / Language / Idioma">
        {TEACHER_LANGUAGES.map((l) => (
          <Link key={l} href={`/connexion?lang=${l}`} className={l === lang ? "font-semibold text-neutral-900" : "underline"}>
            {TEACHER_LANGUAGE_NAMES[l]}
          </Link>
        ))}
      </nav>
    </main>
  );
}

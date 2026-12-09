import type { Metadata } from "next";
import { Wordmark } from "@/components/wordmark";
import { headers } from "next/headers";
import Link from "next/link";
import { UI_LANGUAGES, uiLanguage } from "@/lib/i18n/languages";
import { studentDict } from "@/lib/i18n/student";
import { StudentLoginForm } from "./student-login-form";

const LABELS = { fr: "Français", en: "English", es: "Español" } as const;

/** Before sign-in the class is unknown: use ?lang=, else the browser language. */
async function pickLanguage(searchParams: Promise<{ lang?: string }>) {
  const { lang } = await searchParams;
  if (lang) return uiLanguage(lang);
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
    <main lang={lang} className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-5 py-10">
      <div>
        <p className="mb-6">
          <Wordmark href="/" />
        </p>
        <h1 className="text-[28px] font-semibold">{t.studentSpace}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {t.teacherQuestion}{" "}
          <Link href="/connexion" className="underline">
            {t.teacherLogin}
          </Link>
        </p>
      </div>
      <div className="rounded-2xl bg-white p-6">
        <StudentLoginForm lang={lang} />
      </div>
      <nav className="flex gap-3 text-xs text-neutral-500" aria-label="Langue / Language">
        {UI_LANGUAGES.map((l) => (
          <Link key={l} href={`/eleve/connexion?lang=${l}`} className={l === lang ? "font-semibold text-neutral-900" : "underline"}>
            {LABELS[l]}
          </Link>
        ))}
      </nav>
    </main>
  );
}

import type { Metadata } from "next";
import { SignOutButton } from "@/components/sign-out-button";
import { isRtl } from "@/lib/i18n/languages";
import { requireStudent } from "@/lib/student";
import { JoinForm } from "./join-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await requireStudent();
  return { title: `${t.titleHome} · Exit Ticket` };
}

export default async function StudentHome() {
  const { student, admin, lang, t } = await requireStudent();

  const { data: open } = await admin
    .from("sessions")
    .select("id, submissions(student_id, submitted_at)")
    .eq("section_id", student.section_id)
    .eq("status", "open");
  const pending = (open ?? []).filter(
    (s) => !s.submissions.some((sub) => sub.student_id === student.id && sub.submitted_at),
  );

  return (
    <main lang={lang} dir={isRtl(lang) ? "rtl" : undefined} className="mx-auto max-w-xl px-4 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t.hello(student.first_name)}</h1>
        <SignOutButton label={t.signOut} />
      </header>
      <section className="mt-8 rounded-lg border border-neutral-200 p-6">
        <p className="font-medium">{pending.length > 0 ? t.quizOpen : t.doneToday}</p>
        <p className="mt-1 mb-4 text-sm text-neutral-600">{pending.length > 0 ? t.enterCodeOnBoard : t.whenTeacherLaunches}</p>
        <JoinForm lang={lang} />
      </section>
    </main>
  );
}

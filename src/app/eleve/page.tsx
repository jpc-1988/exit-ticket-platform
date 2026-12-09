import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { isRtl } from "@/lib/i18n/languages";
import { requireStudent } from "@/lib/student";
import { JoinForm } from "./join-form";
import { StudentFrame } from "@/components/student-ui";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await requireStudent();
  return { title: `${t.titleHome} · Exit Ticket` };
}

export default async function StudentHome() {
  const { student, admin, lang, t, sectionName } = await requireStudent();

  const { data: open } = await admin
    .from("sessions")
    .select("id, submissions(student_id, submitted_at)")
    .eq("section_id", student.section_id)
    .eq("status", "open");
  const pending = (open ?? []).filter(
    (s) => !s.submissions.some((sub) => sub.student_id === student.id && sub.submitted_at),
  );

  // Practice: what is still to do, mandatory first; plus today's finished ones.
  const { data: assignments } = await admin
    .from("assignments")
    .select("id, status, due_at, completed_at, round, optional, set:exercise_sets(mandatory, minutes, content)")
    .eq("student_id", student.id)
    .lte("release_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(30);
  const dayAgo = hoursAgo(24);
  const practice = (assignments ?? [])
    // A fragile student borrows round 1 of a mandatory set: optional for them.
    .map((a) => ({ ...a, set: a.set ? { ...a.set, mandatory: a.set.mandatory && !a.optional, minutes: a.optional ? 8 : a.set.minutes } : null }))
    .filter((a) => a.set && (a.status !== "completed" || (a.completed_at && Date.parse(a.completed_at) > dayAgo)))
    .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed") || Number(b.set!.mandatory) - Number(a.set!.mandatory));
  const fmt = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });

  return (
    <StudentFrame lang={lang} dir={isRtl(lang) ? "rtl" : undefined} bar={{ title: sectionName }}>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{t.hello(student.first_name)}</h1>
        <SignOutButton label={t.signOut} />
      </header>

      <section className={`mt-8 rounded-2xl p-6 ${pending.length > 0 ? "bg-blue-700 text-white" : "bg-white"}`}>
        <p className="text-lg font-semibold">{pending.length > 0 ? t.quizOpen : t.noQuizNow}</p>
        <p className={`mt-1 mb-5 ${pending.length > 0 ? "text-white/85" : "text-neutral-600"}`}>{pending.length > 0 ? t.enterCodeOnBoard : t.whenTeacherLaunches}</p>
        <JoinForm lang={lang} highlight={pending.length > 0} />
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">{t.myPractice}</h2>
        {practice.length === 0 ? (
          <p className="mt-1 text-neutral-600">{t.nothingToDo}</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-3">
            {practice.map((a) => {
              const content = a.set!.content as { rounds?: { title?: string }[] };
              const title = content.rounds?.[a.round - 1]?.title ?? content.rounds?.[0]?.title ?? "";
              const done = a.status === "completed";
              return (
                <li key={a.id}>
                  <Link
                    href={`/eleve/exercices/${a.id}`}
                    className={`flex items-center justify-between gap-4 rounded-2xl border-[1.5px] bg-white px-5 py-4 transition-colors ${done ? "border-transparent text-neutral-500" : "border-neutral-200 hover:border-blue-700"}`}
                  >
                    <span>
                      <span className={`block text-sm ${a.set!.mandatory && !done ? "font-medium text-blue-800" : "text-neutral-500"}`}>
                        {a.set!.mandatory ? t.practiceForNextClass : t.optionalPractice}
                        {a.set!.mandatory && a.due_at && !done ? `, ${t.dueBefore(fmt.format(new Date(a.due_at)))}` : ""}
                      </span>
                      <span className="mt-0.5 block text-[17px] font-medium leading-snug">{title}</span>
                    </span>
                    <span className={`shrink-0 text-sm ${done ? "text-green-800" : "font-medium text-blue-800"}`}>
                      {done ? `✓ ${t.done}` : a.status === "in_progress" ? t.continuePractice : `${t.minutesShort(a.set!.minutes)}, ${t.startPractice}`}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </StudentFrame>
  );
}

/** Server-side time cutoff (kept out of the component body). */
function hoursAgo(h: number) {
  return Date.now() - h * 3600 * 1000;
}

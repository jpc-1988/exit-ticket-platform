import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { isRtl } from "@/lib/i18n/languages";
import { requireStudent } from "@/lib/student";
import { practiceWait, WAIT_WINDOW_DAYS } from "@/lib/practice-wait";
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
  const dayAgo = hoursAgo(24);
  // Finished more than a day ago: filtered in the query, so a year of finished practice never
  // pushes unfinished work out of the 30 rows read.
  const { data: assignments } = await admin
    .from("assignments")
    .select("id, status, due_at, completed_at, round, optional, set:exercise_sets(mandatory, minutes, content)")
    .eq("student_id", student.id)
    .lte("release_at", new Date().toISOString())
    .or(`status.neq.completed,completed_at.gt.${new Date(dayAgo).toISOString()}`)
    .order("created_at", { ascending: false })
    .limit(30);
  const practice = (assignments ?? [])
    // A fragile student borrows round 1 of a mandatory set: optional for them.
    .map((a) => ({ ...a, set: a.set ? { ...a.set, mandatory: a.set.mandatory && !a.optional, minutes: a.optional ? 8 : a.set.minutes } : null }))
    .filter((a) => a.set && (a.status !== "completed" || (a.completed_at && Date.parse(a.completed_at) > dayAgo)))
    .sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed") || Number(b.set!.mandatory) - Number(a.set!.mandatory));
  // Nothing to show: say whether something may still come (quiz not closed, practice being
  // written or held for review) or not, so a student who checks and finds nothing keeps checking.
  let wait: ReturnType<typeof practiceWait> | null = null;
  if (practice.length === 0) {
    const since = new Date(hoursAgo(WAIT_WINDOW_DAYS * 24)).toISOString();
    const [{ data: handedIn }, { count: held }] = await Promise.all([
      admin
        .from("submissions")
        .select("submitted_at, session:sessions(status, exercises_status, archive_stats)")
        .eq("student_id", student.id)
        .gt("submitted_at", since),
      admin
        .from("assignments")
        .select("id", { count: "exact", head: true })
        .eq("student_id", student.id)
        .gt("release_at", new Date().toISOString())
        .gt("created_at", since),
    ]);
    wait = practiceWait(handedIn ?? [], held ?? 0, hoursAgo(0));
  }
  const fmt = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });

  return (
    <StudentFrame lang={lang} dir={isRtl(lang) ? "rtl" : undefined} bar={{ title: sectionName }}>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">{t.hello(student.first_name)}</h1>
        <SignOutButton label={t.signOut} />
      </header>

      <section className="mt-8 border-t-[3px] border-ink pt-3">
        <h2 className="text-xl font-bold">{pending.length > 0 ? t.quizOpen : t.noQuizNow}</h2>
        <p className="mt-1 mb-5 text-neutral-600">{pending.length > 0 ? t.enterCodeOnBoard : t.whenTeacherLaunches}</p>
        <JoinForm lang={lang} />
      </section>

      <section className="mt-10 border-t-[3px] border-ink pt-3">
        <h2 className="text-xl font-bold">{t.myPractice}</h2>
        {practice.length === 0 ? (
          wait === "nothing" ? (
            <div className="mt-3 bg-wash px-4 py-4">
              <p className="font-bold">{t.nothingForYou}</p>
              <p className="mt-1 text-neutral-600">{t.allCaughtUp}</p>
            </div>
          ) : (
            <p className="mt-1 text-neutral-600">{wait === "quiz_open" ? t.waitQuizOpen : t.waitPreparing}</p>
          )
        ) : (
          <ul className="mt-2 border-b border-neutral-200">
            {practice.map((a) => {
              const content = a.set!.content as { rounds?: { title?: string }[] };
              const title = content.rounds?.[a.round - 1]?.title ?? content.rounds?.[0]?.title ?? "";
              const done = a.status === "completed";
              return (
                <li key={a.id} className="border-t border-neutral-200 first:border-t-0">
                  <Link
                    href={`/eleve/exercices/${a.id}`}
                    className={`flex items-center justify-between gap-4 py-4 transition-colors ${done ? "text-neutral-500" : "hover:bg-wash"}`}
                  >
                    <span>
                      <span className={`block text-sm ${a.set!.mandatory && !done ? "font-semibold text-blue-800" : "text-neutral-600"}`}>
                        {a.set!.mandatory ? t.practiceForNextClass : t.optionalPractice}
                        {a.set!.mandatory && a.due_at && !done ? `, ${t.dueBefore(fmt.format(new Date(a.due_at)))}` : ""}
                      </span>
                      <span className="mt-0.5 block text-[17px] font-medium leading-snug">{title}</span>
                    </span>
                    <span className={`shrink-0 text-sm ${done ? "text-green-800" : "font-semibold text-blue-700 underline underline-offset-2"}`}>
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

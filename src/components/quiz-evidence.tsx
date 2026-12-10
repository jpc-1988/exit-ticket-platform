import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Section } from "@/components/ui";
import { loadEvidence, type FollowUpSummary, type RecheckLine, type StepLine } from "@/lib/follow-up";
import { requireStaff } from "@/lib/teacher";
import { AutoRefreshWait } from "@/components/auto-refresh-wait";
import { PrintButton, SummaryButton } from "@/components/evidence-buttons";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";

/**
 * One student, one quiz: everything they answered (quiz, practice steps,
 * re-checks) and, after two failed re-checks, a summary to prepare a
 * one-to-one. Printable. Shared by the teacher and the learning specialist
 * (who reads it through RLS and cannot rewrite the summary).
 */
export async function QuizEvidence({ sessionId, studentId }: { sessionId: string; studentId: string }) {
  const { supabase, t, lang, role } = await requireStaff();
  const teacher = role === "teacher";
  const f = t.followUp;

  const [{ data: session }, { data: student }, { data: result }, { data: flag }] = await Promise.all([
    supabase
      .from("sessions")
      .select("id, created_at, slide_from, slide_to, unit:units(title), section:sections(id, name, course:courses(id, name))")
      .eq("id", sessionId)
      .maybeSingle(),
    supabase.from("students").select("id, first_name, last_initial").eq("id", studentId).maybeSingle(),
    supabase.from("quiz_results").select("tier, tier_override").eq("session_id", sessionId).eq("student_id", studentId).maybeSingle(),
    supabase
      .from("flags")
      .select("id, details, resolved_at, created_at")
      .eq("kind", "recheck_failed")
      .eq("session_id", sessionId)
      .eq("student_id", studentId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!session?.section?.course || !student) notFound();
  const evidence = await loadEvidence(supabase, sessionId, studentId);
  if (!evidence) notFound();

  const name = `${student.first_name}${student.last_initial ? ` ${student.last_initial}.` : ""}`;
  const date = new Date(session.created_at).toLocaleDateString(localeOf(lang), { dateStyle: "long", timeZone: "America/New_York" });
  const summary = flag?.details as FollowUpSummary | null | undefined;
  // Written in after() right after the second failed re-check: wait for it rather than offer a button.
  const flagIsRecent = Boolean(flag && Date.parse(flag.created_at) > requestTime() - 90_000);
  const tier = result ? (result.tier_override ?? result.tier) : null;
  // A passed re-check is named with its round and score, not just "done".
  const passedRound = evidence.rounds.find((r) => r.recheck?.passed);
  const status = evidence.assignment
    ? flag
      ? f.failedTwice
      : evidence.assignment.status === "completed"
        ? passedRound?.recheck
          ? t.status.passedRecheck(
              passedRound.round,
              passedRound.recheck.questions.length
                ? { correct: passedRound.recheck.questions.filter((q) => q.choice === q.correct_option).length, of: passedRound.recheck.questions.length }
                : null,
            )
          : f.practiceDone
        : evidence.assignment.status === "in_progress"
          ? f.practiceInProgress
          : f.practiceNotStarted
    : f.noPractice;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 print:gap-4">
      <div>
        <Breadcrumb
          items={
            teacher
              ? [
                  { href: `/enseignant/classes/${session.section.id}`, label: session.section.name },
                  { href: `/enseignant/sessions/${session.id}`, label: t.nav.quiz },
                  { label: name },
                ]
              : [
                  { href: "/specialiste", label: t.specialist.title },
                  { href: `/specialiste/eleves/${student.id}`, label: name },
                  { label: date },
                ]
          }
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{name}</h1>
            <p className="mt-1 text-sm text-neutral-600">
              {f.subtitle(session.section.name, date, session.unit?.title ?? "", session.slide_from, session.slide_to)}
            </p>
            <p className="mt-1 text-sm print:hidden">
              <Link href={teacher ? `/enseignant/classes/${session.section.id}/eleves/${student.id}` : `/specialiste/eleves/${student.id}`} className="text-blue-700 underline underline-offset-2">
                {f.wholePath(student.first_name)}
              </Link>
            </p>
            <p className="mt-1 text-sm text-neutral-600">
              {[evidence.score && f.quizScore(fmt(evidence.score.correct, lang), evidence.score.total, Math.round(evidence.score.pct)), tier && t.tiers[tier], status].filter(Boolean).join(", ")}
            </p>
          </div>
          <PrintButton label={t.common.print} />
        </div>
      </div>

      {flag && (
        <Section title={f.stuck}>
          {summary ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>{summary.summary}</p>
              <p>
                <span className="font-medium">{f.recurring} </span>
                {summary.persistent}
              </p>
              {summary.questions.length > 0 && (
                <div>
                  <p className="font-medium">{f.questions}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {summary.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-[13px] text-neutral-500 print:hidden">
                {f.aiNote}
              </p>
              {teacher && <SummaryButton flagId={flag.id} label={f.rewrite} lang={lang} />}
            </div>
          ) : (
            <div className="text-sm text-neutral-600">
              {flagIsRecent ? (
                <AutoRefreshWait label={f.writing} giveUp={t.common.takingLong} maxSeconds={60} />
              ) : (
                <>
                  <p>{f.notReady}</p>
                  {teacher && <SummaryButton flagId={flag.id} label={f.writeNow} lang={lang} />}
                </>
              )}
            </div>
          )}
        </Section>
      )}

      <Section title={`${t.nav.quiz}${evidence.score ? ` (${fmt(evidence.score.correct, lang)}/${evidence.score.total})` : ""}`}>
        <ol className="flex flex-col gap-3 text-sm">
          {evidence.quiz.map((q) => (
            <li key={q.position} className="break-inside-avoid">
              <p>
                <span className="font-medium">Q{q.position}.</span> {q.prompt}
              </p>
              {q.type === "mcq" ? (
                <Answer options={q.options} choice={q.choice} correct={q.correct_option} t={t} />
              ) : (
                <div className="mt-1 pl-4">
                  <p>
                    <Mark ok={q.score >= 1} half={q.score > 0 && q.score < 1} /> « {q.text?.trim() || f.noAnswer} »
                  </p>
                  {q.score < 1 && q.expected && <p className="text-neutral-500">{t.editor.expected} {q.expected}</p>}
                </div>
              )}
              {q.error && <p className="mt-0.5 pl-4 text-[13px] text-neutral-500">→ {q.error}</p>}
            </li>
          ))}
        </ol>
      </Section>

      {evidence.rounds.map((r) => (
        <Section key={r.round} title={f.round(r.round, r.title)}>
          <ol className="flex flex-col gap-3 text-sm">
            {r.steps.map((s, i) => (s.type === "explain" ? null : <StepView key={i} n={i + 1} s={s} t={t} />))}
          </ol>
          {r.steps.every((s) => s.type === "explain" || !s.done) && <p className="text-sm text-neutral-500">{f.notStarted}</p>}
          {r.recheck && (
            <div className="mt-5 break-inside-avoid">
              <p className="text-sm font-medium">
                {f.recheckOf(r.round)}{" "}
                <span className={r.recheck.passed ? "text-green-800" : "text-red-800"}>
                  {r.recheck.passed ? f.passed : f.failed}
                  {r.recheck.score_pct !== null && r.recheck.questions.length > 0 &&
                    ` (${Math.round((r.recheck.score_pct / 100) * r.recheck.questions.length)}/${r.recheck.questions.length})`}
                </span>
              </p>
              <ol className="mt-2 flex flex-col gap-3 text-sm">
                {r.recheck.questions.map((q: RecheckLine, i) => (
                  <li key={i} className="break-inside-avoid">
                    <p>
                      <span className="font-medium">V{i + 1}.</span> {q.prompt}
                    </p>
                    <Answer options={q.options} choice={q.choice} correct={q.correct_option} t={t} />
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Section>
      ))}
    </div>
  );
}

function StepView({ n, s, t }: { n: number; s: StepLine; t: TeacherDict }) {
  return (
    <li className="break-inside-avoid">
      <p>
        <span className="font-medium">{t.followUp.step(n)}</span> {s.prompt}
      </p>
      {!s.done ? (
        <p className="pl-4 text-neutral-500">{t.followUp.notDone}</p>
      ) : s.type === "mcq" ? (
        <Answer options={s.options} choice={s.choice} correct={s.correct_option} t={t} />
      ) : s.type === "short" ? (
        <div className="mt-1 pl-4">
          <p>« {s.text?.trim() || t.followUp.noAnswer} »</p>
          {s.model_answer && <p className="text-neutral-500">{t.exercises.model} {s.model_answer}</p>}
        </div>
      ) : (
        <p className="mt-1 pl-4">
          <Mark ok={Boolean(s.orderRight)} /> {s.order?.join(" → ")}
        </p>
      )}
    </li>
  );
}

/** The student's choice, and the right answer when they missed it. */
function Answer({ options, choice, correct, t }: { options: string[]; choice: number | null; correct: number | null; t: TeacherDict }) {
  const ok = choice !== null && choice === correct;
  return (
    <div className="mt-1 pl-4">
      <p>
        <Mark ok={ok} /> {choice === null ? t.followUp.noAnswer : options[choice]}
      </p>
      {!ok && correct !== null && <p className="text-neutral-500">{t.followUp.rightAnswer} {options[correct]}</p>}
    </div>
  );
}

function Mark({ ok, half }: { ok: boolean; half?: boolean }) {
  if (half) return <span className="font-medium text-amber-700">½</span>;
  return ok ? <span className="font-medium text-green-700">✓</span> : <span className="font-medium text-red-700">✗</span>;
}

const fmt = (n: number, lang: string) => (Number.isInteger(n) ? String(n) : n.toLocaleString(localeOf(lang), { maximumFractionDigits: 1 }));

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

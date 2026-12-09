import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, DangerZone } from "@/components/ui";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { deleteSection, regenerateStudentCode, removeStudent, resolveFlag, setSectionShare, unblockStudentLogin } from "../../actions";
import { StatusBadge } from "@/components/support-panel";
import { ClassSettingsForm } from "./class-settings-form";
import { after } from "next/server";
import { BriefCard } from "@/components/brief-card";
import { Sparkline } from "@/components/sparkline";
import { briefDue, writeBrief, type Brief } from "@/lib/brief";
import { createAdminClient } from "@/lib/supabase/admin";
import { studentsToSee } from "@/lib/to-see";
import { currentFeedback } from "@/lib/feedback";
import { classHistory, reviewCandidates, type StudentHistory } from "@/lib/review";
import { PrepareQuizForm, type QuizDraft } from "./prepare-quiz-form";
import { RemoveQuizButton } from "./remove-quiz-button";
import { classroomEnabled } from "@/lib/google/config";
import { RosterImportForm } from "./roster-import-form";

// Quiz generation (two model passes + checks) runs in this route's Server Action.
export const maxDuration = 300;

type QuizStatus = "draft" | "generating" | "ready" | "open" | "closed" | "failed";

export default async function SectionPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase, user, t, lang } = await requireTeacher();
  const locale = localeOf(lang);

  const { data: section } = await supabase
    .from("sections")
    .select(
      "id, name, class_code, current_unit_id, last_slide_covered, language, passed_threshold, fragile_threshold, quiz_minutes, quiz_items, short_items, difficulty, review_practice, course:courses(id, name, units(id, title, position, slides(count), materials(id, title, kind))), students(id, first_name, last_initial, login_code), sessions(id, status, slide_from, slide_to, created_at, unit:units(title))",
    )
    .eq("id", sectionId)
    .maybeSingle();
  if (!section || !section.course) notFound();

  const { data: loginBlocked } = await createAdminClient().rpc("student_login_blocked", { p_class_code: section.class_code });

  const students = [...section.students].sort((a, b) =>
    `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, locale),
  );

  // To follow up: students to see (two failed re-checks), mandatory practice not done, faulty exercises.
  const studentIds = section.students.map((st) => st.id);
  const sessionIds = section.sessions.map((q) => q.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [{ data: flags }, { data: pendingWork }, { data: badExercises }, { data: team }, { data: shares }, { data: support }, { data: badItems }] = await Promise.all([
    supabase
      .from("flags")
      .select("id, created_at, student_id, session_id, details")
      .eq("kind", "recheck_failed")
      .is("resolved_at", null)
      .in("student_id", studentIds.length ? studentIds : none)
      .order("created_at", { ascending: false }),
    supabase
      .from("assignments")
      .select("id, student_id, due_at, status, round, set:exercise_sets!inner(mandatory, session:sessions(id, created_at, slide_from, slide_to))")
      .eq("set.mandatory", true)
      .eq("optional", false)
      .neq("status", "completed")
      // Held for the teacher's review (« Relire avant envoi »): not the student's to do yet.
      .lte("release_at", new Date().toISOString())
      .in("student_id", studentIds.length ? studentIds : none),
    supabase
      .from("flags")
      .select("id, session_id, note")
      .eq("kind", "bad_exercise")
      .is("resolved_at", null)
      .in("session_id", sessionIds.length ? sessionIds : none),
    supabase.from("teacher_specialists").select("specialist:teachers!teacher_specialists_specialist_id_fkey(id, display_name)").eq("teacher_id", user.id),
    supabase.from("section_shares").select("specialist_id").eq("section_id", sectionId),
    supabase.from("support_status").select("student_id, status").in("student_id", studentIds.length ? studentIds : none),
    // Questions to check: a likely wrong key, or a question left out of the score after item analysis.
    supabase
      .from("flags")
      .select("id, session_id, note")
      .eq("kind", "bad_item")
      .is("resolved_at", null)
      .in("session_id", sessionIds.length ? sessionIds : none)
      .order("created_at", { ascending: false }),
  ]);
  const specialists = (team ?? []).flatMap((x) => (x.specialist ? [x.specialist] : []));
  const followed = new Map((support ?? []).filter((x) => x.status !== "closed").map((x) => [x.student_id, x.status as "new" | "seen" | "following"]));
  const studentName = (id: string | null) => {
    const st = section.students.find((x) => x.id === id);
    return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
  };
  const quizDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" });
  const nowMs = nowTime();
  const toSee = (flags ?? []).map((f) => ({
    id: f.id,
    name: studentName(f.student_id),
    href: f.session_id ? `/enseignant/sessions/${f.session_id}/eleves/${f.student_id}` : null,
    persistent: (f.details as { persistent?: string } | null)?.persistent ?? null,
  }));
  const pending = (pendingWork ?? [])
    .map((a) => ({
      id: a.id,
      name: studentName(a.student_id),
      started: a.status === "in_progress",
      // Round 2 is only reached by failing the round-1 re-check.
      failedOnce: a.round === 2,
      late: a.due_at ? Date.parse(a.due_at) < nowMs : false,
      due: a.due_at,
      quiz: a.set?.session ? t.klass.quizOfRange(quizDate(a.set.session.created_at), a.set.session.slide_from, a.set.session.slide_to) : null,
      dueLabel: a.due_at ? dueFmt(a.due_at, locale) : null,
      href: a.set?.session ? `/enseignant/sessions/${a.set.session.id}/eleves/${a.student_id}` : null,
    }))
    .sort((x, y) => Number(y.late) - Number(x.late) || x.name.localeCompare(y.name, locale));
  // A failed first re-check shows at once, before the next lesson, not only after round 2.
  const failedOnce = pending.filter((a) => a.failedOnce);
  const notDone = pending.filter((a) => !a.failedOnce);

  const history = await classHistory(supabase, section.id, nowMs, lang);

  // Brief of the latest closed quiz, for the next class with this group.
  const { data: lastClosed } = await supabase
    .from("sessions")
    .select("id, status, created_at, due_at, brief, brief_stage, brief_claimed_at, archive_stats")
    .eq("section_id", section.id)
    .eq("status", "closed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const briefWanted = lastClosed ? briefDue(lastClosed, nowMs) : null;
  if (lastClosed && briefWanted) after(() => writeBrief(createAdminClient(), lastClosed.id, briefWanted, { teacherLanguage: lang }).catch((e) => console.error(e)));
  // On this page the students to see are in « À suivre » just below; only review results are added here.
  const lastToSee = lastClosed ? (await studentsToSee(supabase, lastClosed.id, nowMs, lang)).filter((s) => s.afterReview) : [];
  const { data: lastFeedback } = lastClosed
    ? await supabase.from("ai_feedback").select("session_id, target_kind, target_id, verdict, reasons, comment, snapshot, created_at").eq("session_id", lastClosed.id).eq("target_kind", "brief")
    : { data: [] };

  const reviewOpts = (await reviewCandidates(supabase, section.id)).map((c) => ({
    id: `${c.session_id}|${encodeURIComponent(c.error_key)}`,
    short: c.short,
    label: c.label,
    count: c.count,
    date: new Date(c.session_date).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" }),
  }));

  // A preparation that failed in the last 24 h: its choices are restored in the form.
  const { data: lastPrep } = await supabase
    .from("sessions")
    .select("status, created_at, unit_id, slide_from, slide_to, voice_note, settings")
    .eq("section_id", section.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  type Snap = { minutes?: number; item_count?: number; short_items?: number; language?: string; difficulty?: string; document_ids?: string[]; review?: { count: number; targets: { session_id: string; error_key: string }[] } | null };
  const snap = (lastPrep?.settings ?? {}) as Snap;
  const draft: QuizDraft | null =
    lastPrep?.status === "failed" && Date.parse(lastPrep.created_at) > nowMs - 24 * 3_600_000
      ? {
          unitId: lastPrep.unit_id,
          from: lastPrep.slide_from,
          to: lastPrep.slide_to,
          note: lastPrep.voice_note ?? "",
          documentIds: snap.document_ids ?? [],
          minutes: snap.minutes ?? section.quiz_minutes,
          items: snap.item_count ?? section.quiz_items,
          short: snap.short_items ?? section.short_items,
          language: snap.language ?? section.language,
          difficulty: (snap.difficulty ?? section.difficulty) as QuizDraft["difficulty"],
          reviewCount: snap.review?.count ?? 0,
          reviewIds: (snap.review?.targets ?? []).map((t) => `${t.session_id}|${encodeURIComponent(t.error_key)}`),
        }
      : null;

  const units = [...section.course.units]
    .sort((a, b) => a.position - b.position)
    .map((u) => ({
      id: u.id,
      title: u.title,
      slideCount: u.slides[0]?.count ?? 0,
      documents: u.materials.filter((m) => m.kind !== "slides").map((m) => ({ id: m.id, title: m.title, kind: m.kind })),
    }))
    .filter((u) => u.slideCount > 0);
  const defaultUnit = units.find((u) => u.id === section.current_unit_id) ?? units[0];
  const sessions = [...section.sessions].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);

  const lastDate = lastClosed ? new Date(lastClosed.created_at).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "America/New_York" }) : null;
  const nextFrom = defaultUnit && section.current_unit_id === defaultUnit.id ? section.last_slide_covered + 1 : 1;
  const hasFollowUp = toSee.length > 0 || failedOnce.length > 0 || notDone.length > 0 || (badExercises ?? []).length > 0 || (badItems ?? []).length > 0;
  const NOT_DONE_SHOWN = 5;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: t.nav.myLevels },
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { label: section.name },
          ]}
        />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{section.name}</h1>
            <p className="mt-1 text-neutral-600">
              {t.klass.subtitle(section.course.name, students.length, lastDate)}
            </p>
          </div>
          <p className="text-right text-sm text-neutral-600">
            {t.klass.classCode}
            <span className="block text-2xl font-semibold tracking-[0.14em] text-neutral-900">{section.class_code}</span>
          </p>
        </div>
      </div>

      {loginBlocked && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 p-5 text-red-900">
          <div>
            <p className="font-semibold">{t.klass.loginBlocked}</p>
            <p className="text-sm">{t.klass.loginBlockedHint}</p>
          </div>
          <form action={unblockStudentLogin.bind(null, section.id)}>
            <Button type="submit">{t.klass.unblockLogin}</Button>
          </form>
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <details className="group rounded-2xl bg-white open:pb-6" open={!section.sessions.length || Boolean(draft)}>
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-4 rounded-2xl bg-blue-700 px-6 py-5 text-white group-open:rounded-b-none [&::-webkit-details-marker]:hidden">
              <span>
                <span className="block text-lg font-semibold">{t.klass.endQuiz}</span>
                <span className="block text-[15px] text-white/85">
                  {defaultUnit ? t.klass.resumesAt(nextFrom, defaultUnit.title) : t.klass.uploadFirstShort}
                </span>
              </span>
              <span className="rounded-xl bg-white px-5 py-2.5 font-semibold text-blue-800 group-open:hidden">{t.quizForm.prepare}</span>
              <span className="hidden text-sm text-white/85 group-open:inline">{t.common.close}</span>
            </summary>
            <div className="px-6 pt-6">
              {defaultUnit ? (
                <PrepareQuizForm
                  sectionId={section.id}
                  teacherId={user.id}
                  classSettings={{
                    language: section.language,
                    passedThreshold: section.passed_threshold,
                    fragileThreshold: section.fragile_threshold,
                    quizMinutes: section.quiz_minutes,
                    quizItems: section.quiz_items,
                    shortItems: section.short_items,
                    difficulty: section.difficulty as "accessible" | "standard" | "exigeant",
                  }}
                  units={units}
                  reviewOptions={reviewOpts}
                  draft={draft}
                  defaultUnitId={defaultUnit.id}
                  defaultFrom={nextFrom}
                  lang={lang}
                />
              ) : (
                <p className="text-sm text-neutral-600">{t.klass.uploadFirst}</p>
              )}
            </div>
          </details>

          {hasFollowUp && (
            <section className="rounded-2xl bg-white p-5 sm:p-6">
              <h2 className="text-lg font-semibold">{t.klass.followUp}</h2>
              <p className="text-sm text-neutral-600">{t.klass.followUpHint}</p>
              {toSee.length > 0 && (
                <FollowGroup title={t.klass.toSee} count={toSee.length} hint={t.klass.toSeeHint}>
                  {toSee.map((f) => (
                    <Row
                      key={f.id}
                      who={f.href ? <Link href={f.href} className="font-medium text-blue-800 underline-offset-2 hover:underline">{f.name}</Link> : f.name}
                      what={f.persistent ? t.klass.persistentIdea(f.persistent) : t.klass.summaryPending}
                      end={
                        <form action={resolveFlag.bind(null, f.id, section.id)}>
                          <button type="submit" className="rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-800 hover:bg-red-200">
                            {t.klass.seenWithStudent}
                          </button>
                        </form>
                      }
                    />
                  ))}
                </FollowGroup>
              )}
              {failedOnce.length > 0 && (
                <FollowGroup title={t.klass.failedOnce} count={failedOnce.length} hint={t.klass.failedOnceHint}>
                  {failedOnce.map((a) => (
                    <Row
                      key={a.id}
                      who={a.href ? <Link href={a.href} className="text-blue-800 underline-offset-2 hover:underline">{a.name}</Link> : a.name}
                      what={t.klass.failedOnceLine(a.quiz, a.late ? null : a.dueLabel)}
                      end={a.late ? <span className="rounded-full bg-amber-100 px-3 py-0.5 text-sm font-medium text-amber-800">{t.status.late}</span> : undefined}
                    />
                  ))}
                </FollowGroup>
              )}
              {notDone.length > 0 && (
                <FollowGroup title={t.klass.notDone} count={notDone.length}>
                  {notDone.slice(0, NOT_DONE_SHOWN).map((a) => (
                    <NotDoneRow key={a.id} a={a} t={t} />
                  ))}
                  {notDone.length > NOT_DONE_SHOWN && (
                    <details className="group/more">
                      <summary className="cursor-pointer list-none border-t border-neutral-200 py-2.5 text-sm font-medium text-blue-800 [&::-webkit-details-marker]:hidden">
                        <span className="group-open/more:hidden">{t.klass.seeOthers(notDone.length - NOT_DONE_SHOWN)}</span>
                        <span className="hidden group-open/more:inline">{t.klass.hide}</span>
                      </summary>
                      {notDone.slice(NOT_DONE_SHOWN).map((a) => (
                        <NotDoneRow key={a.id} a={a} t={t} />
                      ))}
                    </details>
                  )}
                </FollowGroup>
              )}
              {(badItems ?? []).length > 0 && (
                <FollowGroup title={t.klass.flaggedItems} count={(badItems ?? []).length}>
                  {(badItems ?? []).map((f) => (
                    <Row
                      key={f.id}
                      who={null}
                      what={
                        <Link href={`/enseignant/sessions/${f.session_id}`} className="text-neutral-800 underline-offset-2 hover:underline">
                          {f.note}
                        </Link>
                      }
                      end={
                        <form action={resolveFlag.bind(null, f.id, section.id)}>
                          <Button variant="link" type="submit">{t.klass.handled}</Button>
                        </form>
                      }
                    />
                  ))}
                </FollowGroup>
              )}
              {(badExercises ?? []).length > 0 && (
                <FollowGroup title={t.klass.flaggedSets} count={(badExercises ?? []).length}>
                  {(badExercises ?? []).map((f) => (
                    <Row
                      key={f.id}
                      who={null}
                      what={
                        f.session_id ? (
                          <Link href={`/enseignant/sessions/${f.session_id}`} className="text-neutral-800 underline-offset-2 hover:underline">
                            {f.note}
                          </Link>
                        ) : (
                          f.note
                        )
                      }
                      end={
                        <form action={resolveFlag.bind(null, f.id, section.id)}>
                          <Button variant="link" type="submit">{t.klass.handled}</Button>
                        </form>
                      }
                    />
                  ))}
                </FollowGroup>
              )}
            </section>
          )}

          {lastClosed && !lastClosed.archive_stats && (
            <BriefCard
              sessionId={lastClosed.id}
              brief={lastClosed.brief as Brief | null}
              writing={Boolean(briefWanted) || Boolean(lastClosed.brief_claimed_at && !lastClosed.brief)}
              toSee={lastToSee}
              feedback={currentFeedback(lastFeedback ?? [])}
              quizLink={{ href: `/enseignant/sessions/${lastClosed.id}`, label: t.brief.quizOf(lastDate ?? "") }}
              lang={lang}
            />
          )}

          {sessions.length > 0 && (
            <section className="rounded-2xl bg-white p-5 sm:p-6">
              <h2 className="mb-2 text-lg font-semibold">{t.klass.quizzes}</h2>
              <ul className="text-[15px]">
                {sessions.map((q) => (
                  <li key={q.id} className="flex items-center gap-4 border-t border-neutral-200 first:border-t-0">
                    <Link href={`/enseignant/sessions/${q.id}`} className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 py-2.5 hover:text-blue-800">
                      <span className="min-w-0">
                        <span className="font-medium">
                          {new Date(q.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" })}
                        </span>
                        <span className="text-neutral-600">
                          {" "}
                          {q.unit?.title}, {t.common.slideRange(q.slide_from, q.slide_to)}
                        </span>
                      </span>
                      <StatusTag status={q.status} label={t.klass.statuses[q.status]} />
                    </Link>
                    <span className="min-w-16 shrink-0 text-right">
                      {q.status !== "open" && <RemoveQuizButton sessionId={q.id} sectionId={section.id} withResults={q.status === "closed"} lang={lang} />}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-6">
          <section className="rounded-2xl bg-white p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold">{t.klass.students}</h2>
              {students.length > 0 && (
                <Link href={`/enseignant/classes/${section.id}/cartes`} className="text-sm font-medium text-blue-800 underline-offset-2 hover:underline">
                  {t.klass.printCards}
                </Link>
              )}
            </div>
            {students.length > 0 ? (
              <>
                <p className="text-sm text-neutral-600">{t.klass.studentsHint}</p>
                <ul className="mt-3">
                  {students.map((s) => (
                    <li key={s.id} className="border-t border-neutral-200 first:border-t-0">
                      <Link href={`/enseignant/classes/${section.id}/eleves/${s.id}`} className="flex items-center justify-between gap-3 py-2 text-[15px] hover:text-blue-800">
                        <span className="font-medium">
                          {s.first_name} {s.last_initial && `${s.last_initial}.`}
                        </span>
                        <span className="flex items-center gap-2">
                          {followed.has(s.id) && <StatusBadge status={followed.get(s.id)!} t={t} />}
                          <Trend h={history.get(s.id)} t={t} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-sm text-neutral-600">{t.klass.noStudents}</p>
            )}
          </section>

          {specialists.length > 0 && (
            <section className="rounded-2xl bg-white p-5">
              <h2 className="text-lg font-semibold">{t.klass.specialist}</h2>
              <p className="text-sm text-neutral-600">{t.klass.specialistHint}</p>
              <ul className="mt-3 flex flex-col gap-2 text-sm">
                {specialists.map((sp) => {
                  const on = (shares ?? []).some((x) => x.specialist_id === sp.id);
                  return (
                    <li key={sp.id} className="flex items-center justify-between gap-3">
                      <span>
                        <span className="font-medium">{sp.display_name || t.team.unnamed}</span>
                        {on && <span className="ml-2 text-neutral-600">{t.klass.follows}</span>}
                      </span>
                      <form action={setSectionShare.bind(null, section.id, sp.id, !on)}>
                        <Button variant={on ? "link" : "secondary"} type="submit">
                          {on ? t.klass.unshare : t.klass.share}
                        </Button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* One panel for the class's tools, not a stack of separate cards. */}
          <section className="divide-y divide-neutral-200 rounded-2xl bg-white px-5">
            <Link
              href={`/enseignant/cours/${section.course.id}/bilan?classe=${section.id}`}
              className="block py-4 font-semibold text-blue-800 hover:text-blue-950 hover:underline underline-offset-2"
            >
              {t.klass.reportLink}
            </Link>
            <details className="py-4" open={students.length === 0}>
            <summary className="cursor-pointer font-semibold">{t.klass.codesAndList}</summary>
            {students.length > 0 && (
              <table className="mt-3 w-full text-sm">
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id} className="border-t border-neutral-200 first:border-t-0">
                      <td className="py-1.5">
                        {s.first_name} {s.last_initial && `${s.last_initial}.`}
                      </td>
                      <td className="py-1.5 tracking-wide tabular-nums">{s.login_code}</td>
                      <td className="py-1.5">
                        <div className="flex justify-end gap-3">
                          <form action={regenerateStudentCode.bind(null, s.id, section.id)}>
                            <Button variant="link" type="submit">{t.klass.newCode}</Button>
                          </form>
                          <form action={removeStudent.bind(null, s.id, section.id)}>
                            <Button variant="link" type="submit">{t.common.remove}</Button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-4 border-t border-neutral-200 pt-4">
              <p className="mb-2 text-sm font-medium">{t.klass.addStudents}</p>
              <RosterImportForm
                sectionId={section.id}
                lang={lang}
                classroom={
                  classroomEnabled()
                    ? {
                        clientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "",
                        existing: students.map((s) => [s.first_name, s.last_initial ?? ""] as [string, string]),
                      }
                    : undefined
                }
              />
            </div>
          </details>

            <details className="py-4" open={!section.sessions.length}>
            <summary className="cursor-pointer font-semibold">{t.klass.settings}</summary>
            <p className="mt-1 text-sm text-neutral-600">{t.klass.settingsHint}</p>
            <div className="mt-4">
              <ClassSettingsForm
                sectionId={section.id}
                defaults={{
                  language: section.language,
                  passedThreshold: section.passed_threshold,
                  fragileThreshold: section.fragile_threshold,
                  quizMinutes: section.quiz_minutes,
                  quizItems: section.quiz_items,
                  shortItems: section.short_items,
                  difficulty: section.difficulty as "accessible" | "standard" | "exigeant",
                  reviewPractice: section.review_practice,
                }}
                lang={lang}
              />
            </div>
          </details>

          <DangerZone
            label={t.klass.deleteClass}
            description={t.klass.deleteClassWhat}
            action={deleteSection.bind(null, section.id, section.course.id)}
            lang={lang}
            bare
          />
          </section>
        </aside>
      </div>
    </div>
  );
}

function FollowGroup({ title, count, hint, children }: { title: string; count: number; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <h3 className="flex items-center gap-2 font-semibold">
        {title}
        <span className="rounded-full bg-neutral-100 px-2.5 text-sm font-medium text-neutral-600">{count}</span>
      </h3>
      {hint && <p className="text-sm text-neutral-500">{hint}</p>}
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Row({ who, what, end }: { who: React.ReactNode; what: React.ReactNode; end?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 border-t border-neutral-200 py-2.5 text-[15px] sm:grid-cols-[120px_minmax(0,1fr)_auto] sm:items-baseline">
      <span className="font-medium">{who}</span>
      <span className="text-neutral-600">{what}</span>
      {end && <span className="sm:justify-self-end">{end}</span>}
    </div>
  );
}

function NotDoneRow({ a, t }: { a: { id: string; name: string; href: string | null; started: boolean; late: boolean; dueLabel: string | null; quiz: string | null }; t: TeacherDict }) {
  return (
    <Row
      who={a.href ? <Link href={a.href} className="text-blue-800 underline-offset-2 hover:underline">{a.name}</Link> : a.name}
      what={t.klass.notDoneLine(a.started, a.quiz, a.late ? null : a.dueLabel)}
      end={a.late ? <span className="rounded-full bg-amber-100 px-3 py-0.5 text-sm font-medium text-amber-800">{t.status.late}</span> : undefined}
    />
  );
}

function StatusTag({ status, label }: { status: QuizStatus; label: string }) {
  const tone = {
    draft: "text-neutral-500",
    generating: "text-blue-800",
    ready: "bg-blue-100 text-blue-800",
    open: "bg-green-100 text-green-800",
    closed: "text-neutral-500",
    failed: "bg-red-100 text-red-800",
  }[status];
  return <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm ${tone}`}>{label}</span>;
}

/** Request time, kept out of the component body (lint: impure call in render). */
function nowTime() {
  return Date.now();
}

/** Last 5 scores, the latest one, and errors still there after a review question. */
function Trend({ h, t }: { h: StudentHistory | undefined; t: TeacherDict }) {
  const last = (h?.quizzes ?? []).slice(-5);
  const taken = last.filter((q) => q.pct !== null);
  if (!taken.length) return <span className="text-xs text-neutral-400">—</span>;
  const persistent = (h?.errors ?? []).filter((e) => e.status === "persistent").length;
  return (
    <span className="flex shrink-0 items-center gap-2 text-sm text-neutral-600">
      {persistent > 0 && (
        <span className="rounded-full bg-amber-100 px-2 text-xs font-medium text-amber-800" title={t.klass.persistentTitle}>
          {t.klass.persistent(persistent)}
        </span>
      )}
      {last.length > 1 && <Sparkline values={last.map((q) => q.pct)} width={56} height={18} />}
      <span className="w-11 text-right tabular-nums">{Math.round(taken.at(-1)!.pct ?? 0)} %</span>
    </span>
  );
}

function dueFmt(iso: string, locale: string) {
  return new Date(iso).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });
}

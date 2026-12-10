import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, buttonClass, DangerZone, KeyValues, Section, Tag, type TagTone } from "@/components/ui";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { deleteSection, regenerateStudentCode, removeStudent, resolveFlag, resolveFlags, setSectionShare, unblockStudentLogin } from "../../actions";
import { groupByStudent } from "@/lib/follow-up-rows";
import { ClassSettingsForm } from "./class-settings-form";
import { after } from "next/server";
import { BriefCard } from "@/components/brief-card";
import { ErrorGrid } from "@/components/error-grid";
import { buildErrorGrid } from "@/lib/error-grid";
import { errorIndex } from "@/lib/errors";
import { briefDue, writeBrief, type Brief } from "@/lib/brief";
import { runPractice } from "@/lib/exercises/publish";
import { practiceByStudent } from "@/lib/exercises/status";
import { createAdminClient } from "@/lib/supabase/admin";
import { studentsToSee } from "@/lib/to-see";
import { currentFeedback } from "@/lib/feedback";
import { reviewCandidates } from "@/lib/review";
import { PrepareQuizForm, type QuizDraft } from "./prepare-quiz-form";
import { RemoveQuizButton } from "./remove-quiz-button";
import { classroomEnabled } from "@/lib/google/config";
import { RosterImportForm } from "./roster-import-form";

// Quiz generation (two model passes + checks) runs in this route's Server Action.
export const maxDuration = 300;

type QuizStatus = "draft" | "generating" | "ready" | "open" | "closed" | "failed";

export default async function SectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ sectionId: string }>;
  searchParams: Promise<{ preparer?: string }>;
}) {
  const { sectionId } = await params;
  const { preparer } = await searchParams;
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
  const [{ data: flags }, { data: pendingWork }, { data: badExercises }, { data: team }, { data: shares }, { data: badItems }] = await Promise.all([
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
      .select("id, session_id, note, details")
      .eq("kind", "bad_exercise")
      .is("resolved_at", null)
      .in("session_id", sessionIds.length ? sessionIds : none),
    supabase.from("teacher_specialists").select("specialist:teachers!teacher_specialists_specialist_id_fkey(id, display_name)").eq("teacher_id", user.id),
    supabase.from("section_shares").select("specialist_id").eq("section_id", sectionId),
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
  const studentName = (id: string | null) => {
    const st = section.students.find((x) => x.id === id);
    return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
  };
  const quizDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" });
  const nowMs = nowTime();
  const quizLabel = (sessionId: string | null) => {
    const q = section.sessions.find((x) => x.id === sessionId);
    return q ? t.klass.quizOfRange(quizDate(q.created_at), q.slide_from, q.slide_to) : null;
  };
  // One row per student (newest quiz first), each quiz on its own line.
  const toSee = groupByStudent(
    (flags ?? []).map((f) => ({
      id: f.id,
      studentId: f.student_id,
      name: studentName(f.student_id),
      quiz: quizLabel(f.session_id),
      href: f.session_id ? `/enseignant/sessions/${f.session_id}/eleves/${f.student_id}` : null,
      persistent: (f.details as { persistent?: string } | null)?.persistent ?? null,
    })),
  );
  const pending = (pendingWork ?? [])
    .map((a) => ({
      id: a.id,
      studentId: a.student_id,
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
  const failedOnce = groupByStudent(pending.filter((a) => a.failedOnce));
  const notDone = groupByStudent(pending.filter((a) => !a.failedOnce));

  // Brief of the latest closed quiz, for the next class with this group.
  const { data: lastClosed } = await supabase
    .from("sessions")
    .select("id, status, created_at, due_at, brief, brief_stage, brief_claimed_at, archive_stats, errors, slide_from, slide_to, exercises_status, unit:units(title)")
    .eq("section_id", section.id)
    .eq("status", "closed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const briefWanted = lastClosed ? briefDue(lastClosed, nowMs) : null;
  if (lastClosed && briefWanted) after(() => writeBrief(createAdminClient(), lastClosed.id, briefWanted, { teacherLanguage: lang }).catch((e) => console.error(e)));
  // Practice the run at close did not finish (function stopped, more sets than one run writes):
  // resumed here, on the page the teacher opens most. A run already under way keeps it (claim).
  if (lastClosed && !lastClosed.archive_stats && (lastClosed.exercises_status === "pending" || lastClosed.exercises_status === "generating")) {
    after(() => runPractice(createAdminClient(), lastClosed.id).catch((e) => console.error("[practice]", e)));
  }
  // On this page the students to see are in « À suivre » just below; only review results are added here.
  const lastToSee = lastClosed ? (await studentsToSee(supabase, lastClosed.id, nowMs, lang)).filter((s) => s.afterReview) : [];
  const { data: lastFeedback } = lastClosed
    ? await supabase.from("ai_feedback").select("session_id, target_kind, target_id, verdict, reasons, comment, snapshot, created_at").eq("session_id", lastClosed.id).eq("target_kind", "brief")
    : { data: [] };

  // Students × errors of the latest closed quiz (not once the year is closed: the students are gone).
  const gridSession = lastClosed && !lastClosed.archive_stats ? lastClosed : null;
  const [{ data: gridResults }, { data: gridItems }, { data: gridSets }, { data: gridSeen }] = gridSession
    ? await Promise.all([
        supabase.from("quiz_results").select("student_id, score_pct, tier, tier_override, errors").eq("session_id", gridSession.id),
        supabase.from("items").select("objective_key, misconceptions").eq("session_id", gridSession.id),
        // Practice after this quiz: a « Non acquis » next to a passed re-check must not read as still failing.
        supabase
          .from("exercise_sets")
          .select("assignments(student_id, status, round, optional, due_at, release_at, rechecks(round, passed, score_pct, answers))")
          .eq("session_id", gridSession.id),
        supabase.from("flags").select("student_id").eq("kind", "recheck_failed").eq("session_id", gridSession.id).not("resolved_at", "is", null),
      ])
    : [{ data: null }, { data: null }, { data: null }, { data: null }];
  const gridPractice = practiceByStudent(
    (gridSets ?? []).flatMap((x) => x.assignments),
    nowMs,
    new Set((gridSeen ?? []).flatMap((f) => (f.student_id ? [f.student_id] : []))),
    lang,
  );
  const gridIdx = gridSession ? errorIndex(gridSession.errors, gridItems ?? []) : null;
  const grid =
    gridSession && gridIdx
      ? buildErrorGrid({
          students: students.map((st) => ({ id: st.id, name: `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` })),
          results: gridResults ?? [],
          short: gridIdx.short,
          label: gridIdx.label,
          locale,
        })
      : null;

  const reviewOpts = (await reviewCandidates(supabase, section.id)).map((c) => ({
    id: `${c.session_id}|${encodeURIComponent(c.error_key)}`,
    short: c.short,
    label: c.label,
    count: c.count,
    retested: c.retested,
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
  const followUpStudents = new Set([...(flags ?? []).map((f) => f.student_id), ...pending.map((a) => a.studentId)]).size;
  const NOT_DONE_SHOWN = 5;
  // The form is open by default for a class with no quiz yet and after a failed preparation.
  const formByDefault = !section.sessions.length || Boolean(draft);
  const formOpen = formByDefault || preparer === "1";
  const here = `/enseignant/classes/${section.id}`;
  const link = "text-blue-700 underline underline-offset-2 hover:text-blue-900";

  return (
    <div className="flex flex-col gap-10">
      <header>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: t.nav.myLevels },
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { label: section.name },
          ]}
        />
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div>
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{section.name}</h1>
            <div className="mt-5">
              <KeyValues
                items={[
                  { label: t.klass.students, value: students.length },
                  { label: t.klass.lastQuiz, value: lastDate ?? "—" },
                  { label: t.klass.classCode, value: section.class_code, mono: true },
                ]}
              />
            </div>
          </div>
          {!formOpen && (
            <div className="max-w-sm print:hidden">
              <Link href={`${here}?preparer=1#preparer`} className={buttonClass("primary")}>
                {t.klass.prepareEndQuiz}
              </Link>
              <p className="mt-2 text-sm text-neutral-600">{defaultUnit ? t.klass.resumesAt(nextFrom, defaultUnit.title) : t.klass.uploadFirstShort}</p>
            </div>
          )}
        </div>
      </header>

      {loginBlocked && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 bg-red-50 px-5 py-4 text-red-900">
          <div className="max-w-3xl">
            <p className="font-bold">{t.klass.loginBlocked}</p>
            <p className="mt-1 text-sm">{t.klass.loginBlockedHint}</p>
          </div>
          <form action={unblockStudentLogin.bind(null, section.id)}>
            <Button type="submit" variant="danger">{t.klass.unblockLogin}</Button>
          </form>
        </div>
      )}

      {formOpen && (
        <Section
          id="preparer"
          title={t.klass.endQuiz}
          aside={
            <span className="flex items-baseline gap-4">
              {defaultUnit && <span>{t.klass.resumesAt(nextFrom, defaultUnit.title)}</span>}
              {!formByDefault && (
                <Link href={here} className={link}>
                  {t.common.close}
                </Link>
              )}
            </span>
          }
        >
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
            <p className="text-neutral-600">{t.klass.uploadFirst}</p>
          )}
        </Section>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-12">
          {hasFollowUp && (
            <Section
              title={t.klass.followUp}
              aside={<span className={`font-bold ${toSee.length > 0 ? "text-red-700" : "text-ink"}`}>{t.common.students(followUpStudents)}</span>}
            >
              <FollowTable t={t}>
                {toSee.map((g) => (
                  <FollowRow
                    key={g.rows[0].id}
                    alert
                    who={g.rows[0].href ? <Link href={g.rows[0].href} className={link}>{g.rows[0].name}</Link> : g.rows[0].name}
                    reason={t.klass.twoFailed}
                    detail={
                      <Lines
                        items={g.rows.map((f) => ({
                          key: f.id,
                          quiz: g.rows.length > 1 && f.quiz ? (f.href ? <Link href={f.href} className={link}>{f.quiz}</Link> : f.quiz) : null,
                          text: f.persistent ? t.klass.persistentIdea(f.persistent) : t.klass.summaryPending,
                        }))}
                      />
                    }
                    end={
                      <form action={resolveFlags.bind(null, g.rows.map((f) => f.id), section.id)}>
                        <Button type="submit" variant="secondary" className="px-3 py-1 text-sm">
                          {t.klass.seenWithStudent}
                        </Button>
                      </form>
                    }
                  />
                ))}
                {failedOnce.map((g) => (
                  <FollowRow
                    key={g.rows[0].id}
                    who={g.rows[0].href ? <Link href={g.rows[0].href} className={link}>{g.rows[0].name}</Link> : g.rows[0].name}
                    reason={t.klass.failedOnce}
                    detail={<Lines items={g.rows.map((a) => ({ key: a.id, quiz: null, text: t.klass.failedOnceLine(a.quiz, a.late ? null : a.dueLabel) }))} />}
                    end={g.rows.some((a) => a.late) ? <Tag tone="amber">{t.status.late}</Tag> : undefined}
                  />
                ))}
                {notDone.slice(0, NOT_DONE_SHOWN).map((g) => (
                  <NotDoneRow key={g.rows[0].id} rows={g.rows} t={t} link={link} />
                ))}
                {(badItems ?? []).map((f) => (
                  <FollowRow
                    key={f.id}
                    who={null}
                    reason={t.klass.flaggedItems}
                    detail={<Link href={`/enseignant/sessions/${f.session_id}`} className={link}>{f.note}</Link>}
                    end={
                      <form action={resolveFlag.bind(null, f.id, section.id)}>
                        <Button variant="link" type="submit">{t.klass.handled}</Button>
                      </form>
                    }
                  />
                ))}
                {(badExercises ?? []).map((f) => (
                  <FollowRow
                    key={f.id}
                    who={null}
                    reason={t.klass.flaggedSets}
                    detail={<FlaggedSet note={f.note} details={f.details} href={f.session_id ? `/enseignant/sessions/${f.session_id}` : null} t={t} link={link} />}
                    end={
                      <form action={resolveFlag.bind(null, f.id, section.id)}>
                        <Button variant="link" type="submit">{t.klass.handled}</Button>
                      </form>
                    }
                  />
                ))}
              </FollowTable>
              {notDone.length > NOT_DONE_SHOWN && (
                <details className="group/more">
                  <summary className="cursor-pointer list-none py-2.5 text-sm font-medium text-blue-700 underline underline-offset-2 [&::-webkit-details-marker]:hidden">
                    <span className="group-open/more:hidden">{t.klass.seeOthers(notDone.length - NOT_DONE_SHOWN)}</span>
                    <span className="hidden group-open/more:inline">{t.klass.hide}</span>
                  </summary>
                  <FollowTable t={t} head={false}>
                    {notDone.slice(NOT_DONE_SHOWN).map((g) => (
                      <NotDoneRow key={g.rows[0].id} rows={g.rows} t={t} link={link} />
                    ))}
                  </FollowTable>
                </details>
              )}
            </Section>
          )}

          {grid && gridSession && (
            <Section
              title={t.grid.title}
              aside={
                <span>
                  <Link href={`/enseignant/sessions/${gridSession.id}`} className={link}>
                    {quizDate(gridSession.created_at)}
                  </Link>
                  {" · "}
                  {gridSession.unit?.title}, {t.common.slideRange(gridSession.slide_from, gridSession.slide_to)}
                  {" · "}
                  <span className="font-bold text-ink">{t.grid.present(grid.present, grid.enrolled)}</span>
                </span>
              }
            >
              <ErrorGrid grid={grid} sessionId={gridSession.id} caption={t.grid.caption(lastDate ?? "")} t={t} practice={gridPractice} />
            </Section>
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
        </div>

        <aside className="flex flex-col gap-12">
          <Section title={t.klass.theClass}>
            <ul className="divide-y divide-neutral-200 border-b border-neutral-200 text-[15px]">
              <li className="py-3">
                <Link href={`/enseignant/cours/${section.course.id}/bilan?classe=${section.id}`} className={link}>
                  {t.klass.reportLink}
                </Link>
              </li>
              {students.length > 0 && (
                <li className="py-3">
                  <Link href={`${here}/eleves`} className={link}>
                    {t.klass.allStudents}
                  </Link>
                </li>
              )}
              <li className="py-3">
                <details id="codes" open={students.length === 0}>
                  <summary className={`cursor-pointer ${link}`}>{t.klass.codesAndList}</summary>
                  {students.length > 0 ? (
                    <table className="mt-3 w-full text-sm">
                      <tbody>
                        {students.map((s) => (
                          <tr key={s.id} className="border-b border-neutral-200 last:border-b-0">
                            <td className="py-1.5">
                              {s.first_name} {s.last_initial && `${s.last_initial}.`}
                            </td>
                            <td className="py-1.5 font-mono tracking-wide">{s.login_code}</td>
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
                  ) : (
                    <p className="mt-2 text-sm text-neutral-600">{t.klass.noStudents}</p>
                  )}
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-semibold">{t.klass.addStudents}</p>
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
              </li>
              {students.length > 0 && (
                <li className="py-3">
                  <Link href={`${here}/cartes`} className={link}>
                    {t.klass.printCards}
                  </Link>
                </li>
              )}
              <li className="py-3">
                <details open={!section.sessions.length}>
                  <summary className={`cursor-pointer ${link}`}>{t.klass.settings}</summary>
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
              </li>
              {specialists.length > 0 && (
                <li className="py-3">
                  <p className="font-semibold">{t.klass.specialist}</p>
                  <ul className="mt-2 flex flex-col gap-2 text-sm">
                    {specialists.map((sp) => {
                      const on = (shares ?? []).some((x) => x.specialist_id === sp.id);
                      return (
                        <li key={sp.id} className="flex items-center justify-between gap-3">
                          <span>
                            <span className="font-medium">{sp.display_name || t.team.unnamed}</span>
                            {on && <span className="ml-2 text-neutral-600">{t.klass.follows}</span>}
                          </span>
                          <form action={setSectionShare.bind(null, section.id, sp.id, !on)}>
                            <Button variant={on ? "link" : "secondary"} type="submit" className={on ? "" : "px-3 py-1 text-sm"}>
                              {on ? t.klass.unshare : t.klass.share}
                            </Button>
                          </form>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2 text-[13px] text-neutral-500">{t.klass.specialistHint}</p>
                </li>
              )}
            </ul>
            <DangerZone
              label={t.klass.deleteClass}
              description={t.klass.deleteClassWhat}
              action={deleteSection.bind(null, section.id, section.course.id)}
              lang={lang}
              bare
            />
          </Section>

          {sessions.length > 0 && (
            <Section title={t.klass.quizzes}>
              <ul className="border-b border-neutral-200 text-sm">
                {sessions.map((q) => (
                  <li key={q.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-neutral-200 py-2 first:border-t-0">
                    <Link href={`/enseignant/sessions/${q.id}`} className="font-bold text-blue-700 underline underline-offset-2 hover:text-blue-900">
                      {new Date(q.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" })}
                    </Link>
                    <span className="text-neutral-700">
                      {q.unit?.title}, {t.common.slideRange(q.slide_from, q.slide_to)}
                    </span>
                    <span className="flex flex-col items-end gap-0.5 text-right">
                      <StatusTag status={q.status} label={t.klass.statuses[q.status]} />
                      {q.status !== "open" && <RemoveQuizButton sessionId={q.id} sectionId={section.id} withResults={q.status === "closed"} lang={lang} />}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </aside>
      </div>
    </div>
  );
}

function FollowTable({ t, head = true, children }: { t: TeacherDict; head?: boolean; children: React.ReactNode }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[640px] table-fixed text-[15px]">
        <colgroup>
          <col className="w-32" />
          <col className="w-48" />
          <col />
          <col className="w-36" />
        </colgroup>
        {head && (
          <thead>
            <tr className="border-b-2 border-neutral-300 text-left text-[13px] font-semibold tracking-wide text-neutral-500 uppercase">
              <th scope="col" className="py-2 pr-3 font-semibold">{t.klass.colStudent}</th>
              <th scope="col" className="py-2 pr-3 font-semibold">{t.klass.colReason}</th>
              <th scope="col" className="py-2 pr-3 font-semibold">{t.klass.colDetail}</th>
              <th scope="col" className="py-2 font-semibold"><span className="sr-only">{t.klass.colAction}</span></th>
            </tr>
          </thead>
        )}
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A flagged practice set on one line: its title, and the reviewer's note behind a click. */
function FlaggedSet({ note, details, href, t, link }: { note: string | null; details: unknown; href: string | null; t: TeacherDict; link: string }) {
  const d = (details ?? {}) as { title?: string; problem?: string | null };
  // Flags written before the note was split keep everything in `note`.
  const split = d.problem !== undefined;
  const label = t.klass.flaggedSetTitle(split ? (d.title ?? "") : "");
  const body = split ? d.problem : note;
  return (
    <div>
      {href ? <Link href={href} className={link}>{label}</Link> : label}
      {body && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[13px] text-neutral-500 underline underline-offset-2">{t.klass.checkerFound}</summary>
          <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed">{body}</p>
        </details>
      )}
    </div>
  );
}

function FollowRow({ who, reason, detail, end, alert = false }: { who: React.ReactNode; reason: string; detail: React.ReactNode; end?: React.ReactNode; alert?: boolean }) {
  return (
    <tr className="border-b border-neutral-200 align-baseline">
      <td className="py-2.5 pr-3 font-medium">
        {alert && <span aria-hidden className="mr-2 inline-block h-2.5 w-2.5 bg-red-700" />}
        {who}
      </td>
      <td className="py-2.5 pr-3">{reason}</td>
      <td className="py-2.5 pr-3 text-neutral-600">{detail}</td>
      <td className="py-2.5 text-right">{end}</td>
    </tr>
  );
}

function NotDoneRow({
  rows,
  t,
  link,
}: {
  rows: { id: string; name: string; href: string | null; started: boolean; late: boolean; dueLabel: string | null; quiz: string | null }[];
  t: TeacherDict;
  link: string;
}) {
  const a = rows[0];
  return (
    <FollowRow
      who={a.href ? <Link href={a.href} className={link}>{a.name}</Link> : a.name}
      reason={t.klass.notDone}
      detail={<Lines items={rows.map((r) => ({ key: r.id, quiz: null, text: t.klass.notDoneLine(r.started, r.quiz, r.late ? null : r.dueLabel) }))} />}
      end={rows.some((r) => r.late) ? <Tag tone="amber">{t.status.late}</Tag> : undefined}
    />
  );
}

/** One line per quiz inside a student's row; a single line stays plain text. */
function Lines({ items }: { items: { key: string; quiz: React.ReactNode; text: string }[] }) {
  if (items.length === 1 && !items[0].quiz) return <>{items[0].text}</>;
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((i) => (
        <li key={i.key}>
          {i.quiz && <span className="mr-1">{i.quiz}{"\u00a0:"}</span>}
          {i.text}
        </li>
      ))}
    </ul>
  );
}

function StatusTag({ status, label }: { status: QuizStatus; label: string }) {
  const tone: Record<QuizStatus, TagTone | null> = { draft: null, generating: "blue", ready: "blue", open: "green", closed: null, failed: "red" };
  const tt = tone[status];
  return tt ? <Tag tone={tt}>{label}</Tag> : <span className="text-sm text-neutral-500">{label}</span>;
}

/** Request time, kept out of the component body (lint: impure call in render). */
function nowTime() {
  return Date.now();
}

function dueFmt(iso: string, locale: string) {
  return new Date(iso).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });
}

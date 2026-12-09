import { notFound } from "next/navigation";
import Link from "next/link";
import { Breadcrumb, Button, Section, Notice } from "@/components/ui";
import { languageName } from "@/lib/i18n/languages";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { deleteSession } from "../../classes/[sectionId]/quiz-actions";
import { getLiveStatus } from "./actions";
import { LivePanel } from "./live-panel";
import { PreparationPanel } from "./preparation-panel";
import { prepProgress } from "@/lib/ai/prepare";
import type { ExerciseContent } from "@/lib/ai/exercises";
import { DuplicateForm } from "./duplicate-form";
import { ExercisesPanel, type PanelSet } from "./exercises-panel";
import { QuizEditor } from "./quiz-editor";
import { Results } from "./results";
import { practiceStatus } from "@/lib/exercises/status";
import { errorIndex } from "@/lib/errors";
import { reviewOf } from "@/lib/review";
import { after } from "next/server";
import { BriefCard } from "@/components/brief-card";
import { briefDue, writeBrief, type Brief } from "@/lib/brief";
import { studentsToSee } from "@/lib/to-see";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentFeedback } from "@/lib/feedback";
import { briefCostUsd } from "@/lib/ai/budget";

// Closing a quiz grades short answers and computes tiers in this route's Server Action.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

type Objective = { key: string; label: string };
type Misconception = { option: number; misconception: string };
type Rubric = { expected: string; full_credit: string; partial_credit: string };
type Generation = {
  ms?: number;
  cost_usd?: number;
  has_pdf?: boolean;
  unseen_slides?: number[];
  edits_cost_usd?: number;
  exercises_cost_usd?: number;
  finalize?: { cost_usd?: number; at?: string };
  review?: { requested: number; kept: number; problems: string[] } | null;
  dropped_items?: number;
  planned_items?: number;
  bank?: { offered: number; reused: number; saved_usd: number | null } | null;
};

export default async function SessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase, t, lang } = await requireTeacher();
  const locale = localeOf(lang);

  const { data: session } = await supabase
    .from("sessions")
    .select(
      "id, status, slide_from, slide_to, voice_note, join_code, objectives, errors, error, generation, brief, brief_stage, brief_claimed_at, archive_stats, settings, duration_seconds, due_at, exercises_status, exercises_error, section:sections(id, name, course:courses(id, name, sections(id, name))), unit:units(id, title), items(*)",
    )
    .eq("id", sessionId)
    .maybeSingle();
  if (!session?.section?.course) notFound();

  const objectives = (session.objectives as Objective[]) ?? [];
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const gen = (session.generation as Generation) ?? {};
  const unverified = items.filter((i) => !i.checker_passed).length;
  const hasPrep = Boolean((session.generation as { prep?: unknown } | null)?.prep);

  // The teacher's verdicts on this quiz's AI output (edits are a log, not verdicts).
  const { data: feedbackRows } = await supabase
    .from("ai_feedback")
    .select("session_id, target_kind, target_id, verdict, reasons, comment, snapshot, created_at")
    .eq("session_id", sessionId)
    .neq("verdict", "edited");
  const feedback = currentFeedback(feedbackRows ?? []);

  let results: React.ReactNode = null;
  let briefCard: React.ReactNode = null;
  let exercises: React.ReactNode = null;
  if (session.status === "closed" && session.archive_stats) {
    results = <ArchivedStats stats={session.archive_stats as ArchiveStats} errors={session.errors} items={items} t={t} lang={lang} />;
  } else if (session.status === "closed") {
    const [{ data: quizResults }, { data: scores }, { data: responses }, { data: students }, { data: absences }, { data: subs }] = await Promise.all([
      supabase.from("quiz_results").select("*").eq("session_id", session.id),
      supabase.from("objective_scores").select("*").eq("session_id", session.id),
      supabase.from("responses").select("item_id, student_id, answer, score, error_key, graded_by, model_score, updated_at").in("item_id", items.map((i) => i.id)),
      supabase.from("students").select("id, first_name, last_initial").eq("section_id", session.section.id),
      supabase.from("session_absences").select("student_id").eq("session_id", session.id),
      supabase.from("submissions").select("student_id").eq("session_id", session.id),
    ]);
    const { data: sets } = await supabase
      .from("exercise_sets")
      .select("id, objective_key, tier, group_key, misconceptions, minutes, checker_passed, checker_note, content, held, withheld, assignments(student_id, status, round, optional, due_at, release_at, rechecks(round, passed))")
      .eq("session_id", session.id)
      .order("objective_key");
    const nameOf = (id: string) => {
      const st = (students ?? []).find((x) => x.id === id);
      return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
    };
    const nowMs = requestTime();
    // Targeted review: for each review question, did the students who made that error last time get it right?
    const reviewItems = items.filter((i) => reviewOf(i.review_of));
    const earlierIds = [...new Set(reviewItems.map((i) => reviewOf(i.review_of)!.session_id))];
    const { data: earlier } = earlierIds.length
      ? await supabase.from("sessions").select("id, created_at, slide_from, slide_to, errors, items(objective_key, misconceptions), quiz_results(student_id, errors)").in("id", earlierIds)
      : { data: [] };
    const participants = new Set((subs ?? []).map((x) => x.student_id));
    const reviewReport = reviewItems.map((it) => {
      const ro = reviewOf(it.review_of)!;
      const src = (earlier ?? []).find((e) => e.id === ro.session_id);
      const idx = errorIndex(src?.errors ?? null, src?.items ?? []);
      const had = (src?.quiz_results ?? []).filter((r) => r.errors.includes(ro.error_key) && participants.has(r.student_id)).map((r) => r.student_id);
      const score = (sid: string) => Number((responses ?? []).find((r) => r.item_id === it.id && r.student_id === sid)?.score ?? 0);
      const allRate = participants.size ? [...participants].reduce((n, sid) => n + score(sid), 0) / participants.size : 0;
      return {
        position: it.position,
        prompt: it.prompt,
        label: idx.label(ro.error_key),
        short: idx.short(ro.error_key),
        from: src
          ? t.klass.quizOfRange(new Date(src.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" }), src.slide_from, src.slide_to)
          : "?",
        had: had.length,
        fixed: had.filter((sid) => score(sid) >= 1).length,
        still: had.filter((sid) => score(sid) < 1).map(nameOf),
        classRate: allRate,
      };
    });
    const { data: seenFlags } = await supabase
      .from("flags")
      .select("student_id")
      .eq("kind", "recheck_failed")
      .eq("session_id", session.id)
      .not("resolved_at", "is", null);
    const seen = new Set((seenFlags ?? []).map((f) => f.student_id));
    // Each student's practice for this quiz (mandatory first), for the "Par élève" table.
    const practiceOf = new Map<string, ReturnType<typeof practiceStatus>>();
    for (const set of sets ?? []) {
      for (const a of [...set.assignments].sort((x, y) => Number(x.optional) - Number(y.optional))) {
        if (!practiceOf.has(a.student_id)) practiceOf.set(a.student_id, practiceStatus(a, nowMs, seen.has(a.student_id), lang));
      }
    }
    const panelSets: PanelSet[] = (sets ?? []).map((x) => ({
      id: x.id,
      objective_key: x.objective_key,
      objective_label: objectives.find((o) => o.key === x.objective_key)?.label,
      tier: x.tier as PanelSet["tier"],
      group_key: x.group_key,
      misconceptions: x.misconceptions,
      minutes: x.minutes,
      checker_passed: x.checker_passed,
      checker_note: x.checker_note,
      content: x.content as unknown as ExerciseContent,
      held: x.held,
      withheld: x.withheld,
      students: x.assignments
        .map((a) => ({ id: a.student_id, name: nameOf(a.student_id), optional: a.optional, ...practiceStatus(a, nowMs, seen.has(a.student_id), lang) }))
        .sort((a, b) => Number(a.optional) - Number(b.optional) || a.name.localeCompare(b.name, locale)),
    }));
    // Brief for the next class: written after the response when due (at close, then after the exercises' due date).
    const due = briefDue(session, nowMs);
    if (due) after(() => writeBrief(createAdminClient(), session.id, due, { teacherLanguage: lang }).catch((e) => console.error(e)));
    briefCard = (
      <BriefCard
        sessionId={session.id}
        brief={session.brief as Brief | null}
        writing={Boolean(due) || Boolean(session.brief_claimed_at && !session.brief)}
        toSee={await studentsToSee(supabase, session.id, nowMs, lang)}
        feedback={feedback}
        lang={lang}
      />
    );
    exercises = (
      <Section title={t.session.exercises}>
        <ExercisesPanel
          sessionId={session.id}
          status={session.exercises_status}
          error={session.exercises_error}
          dueAt={session.due_at}
          sets={panelSets}
          feedback={feedback}
          lang={lang}
        />
      </Section>
    );
    results = (
      <Results
        sessionId={session.id}
        objectives={objectives}
        errorsCatalogue={session.errors}
        items={items}
        results={quizResults ?? []}
        legacyScored={(scores ?? []).length > 0}
        objectiveScores={scores ?? []}
        responses={responses ?? []}
        students={students ?? []}
        absentIds={(absences ?? []).map((a) => a.student_id)}
        participantIds={(subs ?? []).map((s) => s.student_id)}
        error={session.error}
        practice={Object.fromEntries(practiceOf)}
        review={reviewReport}
        feedback={feedback}
        scoredAt={gen.finalize?.at ?? null}
        lang={lang}
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
      <div>
        <Breadcrumb
          items={[
            { href: `/enseignant/cours/${session.section.course.id}`, label: session.section.course.name },
            { href: `/enseignant/classes/${session.section.id}`, label: session.section.name },
            { label: t.nav.quiz },
          ]}
        />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
          {t.session.title(session.unit?.title ?? "", session.slide_from, session.slide_to)}
        </h1>
        <p className="mt-1 text-sm text-neutral-600">{settingsSummary(session.settings, session.duration_seconds, t)}</p>
        {session.voice_note && <p className="mt-1 text-sm text-neutral-600">{t.session.note} {session.voice_note}</p>}
      </div>

      {session.archive_stats !== null && <Notice tone="info">{t.yearEnd.archived}</Notice>}
      {session.status === "failed" && !hasPrep && <Notice tone="error">{t.session.failed(session.error ?? "")}</Notice>}
      {(session.status === "generating" || (session.status === "failed" && hasPrep)) && (
        <Section title={t.prep.title}>
          <PreparationPanel sessionId={session.id} initial={prepProgress(session.status, session.error, session.generation, lang)} lang={lang} />
        </Section>
      )}
      {gen.planned_items !== undefined && items.filter((i) => !i.review_of).length < gen.planned_items && session.status !== "generating" && (
        <Notice tone="info">
          {t.session.dropped(items.filter((i) => !i.review_of).length, gen.planned_items)}
        </Notice>
      )}
      {gen.unseen_slides?.length ? <Notice tone="info">{t.session.unseenSlides(gen.unseen_slides)}</Notice> : null}
      {gen.review && gen.review.kept < gen.review.requested && (
        <Notice tone="info">
          {t.session.reviewKept(gen.review.kept, gen.review.requested)}
        </Notice>
      )}
      {gen.bank?.reused ? (
        <p className="text-sm text-neutral-600">
          {t.bank.reusedNote(gen.bank.reused)}{" "}
          <Link href={`/enseignant/unites/${session.unit?.id}/banque`} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
            {t.bank.link}
          </Link>
        </p>
      ) : null}

      {(session.status === "ready" || session.status === "open") && (
        <Section>
          <LivePanel sessionId={session.id} initial={await getLiveStatus(session.id)} joinCode={session.join_code} lang={lang} />
        </Section>
      )}

      {briefCard}
      {exercises}
      {results}

      {objectives.length > 0 && session.status !== "closed" && (
        <Section title={t.session.objectives}>
          <ul className="flex flex-col gap-1 text-sm">
            {objectives.map((o) => (
              <li key={o.key}>
                <span className="mr-2 tabular-nums tracking-wide text-neutral-500">{o.key}</span>
                {o.label}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {items.length > 0 && (
        <details className="border-t-[3px] border-ink pt-3" open={session.status === "ready"}>
          <summary className="cursor-pointer text-xl font-bold">
            {t.session.questions(items.length)}
            <span className="ml-3 text-xs font-normal text-neutral-500">
              {t.session.questionsMeta(session.status === "ready", unverified)}
            </span>
          </summary>
          {gen.has_pdf === false && (
            <div className="mt-4">
              <Notice tone="error">{t.session.noPdf}</Notice>
            </div>
          )}
          <div className="mt-4">
            <QuizEditor
              sessionId={session.id}
              objectives={objectives}
              editable={session.status === "ready"}
              feedback={session.status === "closed" ? undefined : feedback}
              lang={lang}
              items={items.map((it) => ({
                id: it.id,
                position: it.position,
                objective_key: it.objective_key,
                type: it.type,
                prompt: it.prompt,
                options: (it.options as string[] | null) ?? [],
                correct_option: it.correct_option,
                misconceptions: (it.misconceptions as Misconception[] | null) ?? [],
                rubric: it.rubric as Rubric | null,
                explanation: it.explanation ?? "",
                source_slides: it.source_slides,
                is_spaced_review: it.is_spaced_review,
                checker_passed: it.checker_passed,
                checker_note: it.checker_note,
                excluded: it.excluded,
                teacher_written: it.teacher_written,
              }))}
            />
          </div>
        </details>
      )}

      {items.length > 0 && session.status !== "generating" && session.status !== "failed" && (
        <details className="border-t-[3px] border-ink pt-3">
          <summary className="cursor-pointer text-xl font-bold">{t.session.reuse}</summary>
          <div className="mt-4">
            <DuplicateForm
              sessionId={session.id}
              sections={session.section.course.sections.filter((s) => s.id !== session.section!.id).sort((a, b) => a.name.localeCompare(b.name, locale))}
              lang={lang}
            />
          </div>
        </details>
      )}

      <AiCosts gen={gen} briefUsd={briefCostUsd(session.brief)} t={t} />

      {session.status !== "open" && (
        <form action={deleteSession.bind(null, session.id, session.section.id)} className="print:hidden">
          <Button variant="link" type="submit">
            {t.session.deleteQuiz}
          </Button>
        </form>
      )}
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

/** Technical detail, folded: what the AI calls of this quiz cost. */
function AiCosts({ gen, briefUsd, t }: { gen: Generation; briefUsd: number; t: TeacherDict }) {
  const c = t.session.costs;
  const lines = [
    gen.cost_usd !== undefined && c.generation(gen.cost_usd.toFixed(3), gen.ms !== undefined ? Math.round(gen.ms / 1000) : null),
    gen.edits_cost_usd && c.edits(gen.edits_cost_usd.toFixed(3)),
    gen.finalize?.cost_usd !== undefined && c.grading(gen.finalize.cost_usd.toFixed(3)),
    gen.exercises_cost_usd && c.exercises(gen.exercises_cost_usd.toFixed(3)),
    briefUsd > 0 && c.briefs(briefUsd.toFixed(3)),
    gen.bank?.reused && t.bank.cost(gen.bank.reused, gen.bank.saved_usd !== null ? gen.bank.saved_usd.toFixed(3) : null),
  ].filter(Boolean) as string[];
  if (!lines.length) return null;
  const total = (gen.cost_usd ?? 0) + (gen.edits_cost_usd ?? 0) + (gen.finalize?.cost_usd ?? 0) + (gen.exercises_cost_usd ?? 0) + briefUsd;
  return (
    <details className="text-[13px] text-neutral-500 print:hidden">
      <summary className="cursor-pointer">{c.total(total.toFixed(3))}</summary>
      <ul className="mt-1 flex flex-col gap-0.5 pl-4">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </details>
  );
}

function settingsSummary(settings: unknown, durationSeconds: number, t: TeacherDict) {
  const st = (settings ?? {}) as { language?: string; difficulty?: string; item_count?: number; short_items?: number; document_ids?: string[] };
  const diff = st.difficulty as keyof TeacherDict["settings"]["difficulties"] | undefined;
  const parts = [
    st.language && languageName(st.language),
    `${Math.round(durationSeconds / 60)} min`,
    st.item_count !== undefined && t.session.itemsLine(st.item_count, st.short_items ?? 0),
    diff && t.settings.difficulties[diff] && t.session.difficultyLine(t.settings.difficulties[diff].label),
    st.document_ids?.length && t.session.documentsLine(st.document_ids.length),
  ];
  return parts.filter(Boolean).join(", ");
}

type ArchiveStats = {
  participants: number;
  absent: number;
  avg_pct: number | null;
  tiers: Partial<Record<"passed" | "fragile" | "not_understood", number>>;
  errors: Record<string, number>;
  practice?: { mandatory_assigned: number; mandatory_completed: number; failed_twice: number };
};

/** What a quiz keeps once the year is closed: class counts and averages, no student. */
function ArchivedStats({ stats, errors, items, t, lang }: { stats: ArchiveStats; errors: unknown; items: { objective_key: string; misconceptions: unknown }[]; t: TeacherDict; lang: string }) {
  const a = t.archive;
  const idx = errorIndex(errors as never, items as never);
  const top = Object.entries(stats.errors ?? {}).sort((x, y) => y[1] - x[1]).slice(0, 5);
  const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n).toLocaleString(localeOf(lang))} %`);
  return (
    <Section title={a.title}>
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
        <div>
          <dt className="text-neutral-500">{a.participants}</dt>
          <dd className="text-lg font-semibold">{stats.participants}</dd>
        </div>
        <div>
          <dt className="text-neutral-500">{a.average}</dt>
          <dd className="text-lg font-semibold">{pct(stats.avg_pct)}</dd>
        </div>
        {(["passed", "fragile", "not_understood"] as const).map((k) => (
          <div key={k}>
            <dt className="text-neutral-500">{t.tiers[k]}</dt>
            <dd className="text-lg font-semibold">{stats.tiers?.[k] ?? 0}</dd>
          </div>
        ))}
        {stats.practice && stats.practice.mandatory_assigned > 0 && (
          <div>
            <dt className="text-neutral-500">{a.practiceDone}</dt>
            <dd className="text-lg font-semibold">
              {stats.practice.mandatory_completed}/{stats.practice.mandatory_assigned}
            </dd>
          </div>
        )}
      </dl>
      {top.length > 0 && (
        <div className="mt-5 text-sm">
          <p className="font-medium">{a.errors}</p>
          <ul className="mt-1 flex flex-col gap-1 text-neutral-800">
            {top.map(([key, n]) => (
              <li key={key}>
                {idx.short(key)} <span className="text-neutral-500">({a.students(n)})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

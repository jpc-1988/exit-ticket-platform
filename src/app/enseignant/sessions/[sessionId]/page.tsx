import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, Notice } from "@/components/ui";
import { languageName } from "@/lib/i18n/languages";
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
  edits_cost_usd?: number;
  exercises_cost_usd?: number;
  finalize?: { cost_usd?: number };
  review?: { requested: number; kept: number; problems: string[] } | null;
  dropped_items?: number;
  planned_items?: number;
};

export default async function SessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase } = await requireTeacher();

  const { data: session } = await supabase
    .from("sessions")
    .select(
      "id, status, slide_from, slide_to, voice_note, join_code, objectives, errors, error, generation, brief, brief_stage, brief_claimed_at, settings, duration_seconds, due_at, exercises_status, exercises_error, section:sections(id, name, course:courses(id, name, sections(id, name))), unit:units(id, title), items(*)",
    )
    .eq("id", sessionId)
    .maybeSingle();
  if (!session?.section?.course) notFound();

  const objectives = (session.objectives as Objective[]) ?? [];
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const gen = (session.generation as Generation) ?? {};
  const unverified = items.filter((i) => !i.checker_passed).length;
  const hasPrep = Boolean((session.generation as { prep?: unknown } | null)?.prep);

  let results: React.ReactNode = null;
  let briefCard: React.ReactNode = null;
  let exercises: React.ReactNode = null;
  if (session.status === "closed") {
    const [{ data: quizResults }, { data: scores }, { data: responses }, { data: students }, { data: absences }, { data: subs }] = await Promise.all([
      supabase.from("quiz_results").select("*").eq("session_id", session.id),
      supabase.from("objective_scores").select("*").eq("session_id", session.id),
      supabase.from("responses").select("item_id, student_id, answer, score, error_key").in("item_id", items.map((i) => i.id)),
      supabase.from("students").select("id, first_name, last_initial").eq("section_id", session.section.id),
      supabase.from("session_absences").select("student_id").eq("session_id", session.id),
      supabase.from("submissions").select("student_id").eq("session_id", session.id),
    ]);
    const { data: sets } = await supabase
      .from("exercise_sets")
      .select("id, objective_key, tier, group_key, misconceptions, minutes, checker_passed, checker_note, content, assignments(student_id, status, round, optional, due_at, rechecks(round, passed))")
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
          ? `${new Date(src.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "America/New_York" })}, diapos ${src.slide_from}–${src.slide_to}`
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
        if (!practiceOf.has(a.student_id)) practiceOf.set(a.student_id, practiceStatus(a, nowMs, seen.has(a.student_id)));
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
      students: x.assignments
        .map((a) => ({ id: a.student_id, name: nameOf(a.student_id), optional: a.optional, ...practiceStatus(a, nowMs, seen.has(a.student_id)) }))
        .sort((a, b) => Number(a.optional) - Number(b.optional) || a.name.localeCompare(b.name, "fr")),
    }));
    // Brief for the next class: written after the response when due (at close, then after the exercises' due date).
    const due = briefDue(session, nowMs);
    if (due) after(() => writeBrief(createAdminClient(), session.id, due).catch((e) => console.error(e)));
    briefCard = (
      <BriefCard
        sessionId={session.id}
        brief={session.brief as Brief | null}
        writing={Boolean(due) || Boolean(session.brief_claimed_at && !session.brief)}
        toSee={await studentsToSee(supabase, session.id, nowMs)}
      />
    );
    exercises = (
      <Card title="Exercices ciblés">
        <ExercisesPanel
          sessionId={session.id}
          status={session.exercises_status}
          error={session.exercises_error}
          dueAt={session.due_at}
          sets={panelSets}
        />
      </Card>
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
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: `/enseignant/cours/${session.section.course.id}`, label: session.section.course.name },
            { href: `/enseignant/classes/${session.section.id}`, label: session.section.name },
            { label: "Quiz" },
          ]}
        />
        <h1 className="text-2xl font-semibold">
          Quiz · {session.unit?.title} · diapos {session.slide_from}–{session.slide_to}
        </h1>
        <p className="mt-1 text-sm text-neutral-600">{settingsSummary(session.settings, session.duration_seconds)}</p>
        {session.voice_note && <p className="mt-1 text-sm text-neutral-600">Note : {session.voice_note}</p>}
      </div>

      {session.status === "failed" && !hasPrep && <Notice tone="error">La génération a échoué : {session.error}</Notice>}
      {(session.status === "generating" || (session.status === "failed" && hasPrep)) && (
        <Card title="Préparation du quiz">
          <PreparationPanel sessionId={session.id} initial={prepProgress(session.status, session.error, session.generation)} />
        </Card>
      )}
      {gen.planned_items !== undefined && items.filter((i) => !i.review_of).length < gen.planned_items && session.status !== "generating" && (
        <Notice tone="info">
          {items.filter((i) => !i.review_of).length} questions sur les {gen.planned_items} prévues : les autres n&apos;ont pas passé la vérification et ont été retirées.
        </Notice>
      )}
      {gen.review && gen.review.kept < gen.review.requested && (
        <Notice tone="info">
          Révision ciblée : {gen.review.kept}/{gen.review.requested} question{gen.review.requested > 1 ? "s" : ""} retenue
          {gen.review.kept > 1 ? "s" : ""} par le vérificateur.{gen.review.problems.length > 0 && ` ${gen.review.problems.join(" ")}`}
        </Notice>
      )}

      {(session.status === "ready" || session.status === "open") && (
        <Card>
          <LivePanel sessionId={session.id} initial={await getLiveStatus(session.id)} joinCode={session.join_code} />
        </Card>
      )}

      {briefCard}
      {exercises}
      {results}

      {objectives.length > 0 && session.status !== "closed" && (
        <Card title="Objectifs mesurés">
          <ul className="flex flex-col gap-1 text-sm">
            {objectives.map((o) => (
              <li key={o.key}>
                <span className="mr-2 font-mono text-neutral-400">{o.key}</span>
                {o.label}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {items.length > 0 && (
        <details className="rounded-lg border border-neutral-200 bg-white p-5" open={session.status === "ready"}>
          <summary className="cursor-pointer font-semibold">
            Questions et corrigé ({items.length})
            <span className="ml-3 text-xs font-normal text-neutral-500">
              {session.status === "ready" && "modifiables avant le lancement · "}
              {unverified ? `${unverified} non validée(s) par le vérificateur` : "toutes validées par le vérificateur"}
            </span>
          </summary>
          {gen.has_pdf === false && (
            <div className="mt-4">
              <Notice tone="error">Généré sans PDF : seul le texte des diapositives a été lu, pas les images.</Notice>
            </div>
          )}
          <div className="mt-4">
            <QuizEditor
              sessionId={session.id}
              objectives={objectives}
              editable={session.status === "ready"}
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
              }))}
            />
          </div>
        </details>
      )}

      {items.length > 0 && session.status !== "generating" && session.status !== "failed" && (
        <details className="rounded-lg border border-neutral-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-medium">Réutiliser ce quiz dans une autre classe</summary>
          <div className="mt-4">
            <DuplicateForm
              sessionId={session.id}
              sections={session.section.course.sections.filter((s) => s.id !== session.section!.id).sort((a, b) => a.name.localeCompare(b.name, "fr"))}
            />
          </div>
        </details>
      )}

      <AiCosts gen={gen} />

      {session.status !== "open" && (
        <form action={deleteSession.bind(null, session.id, session.section.id)} className="print:hidden">
          <Button variant="link" type="submit">
            Supprimer ce quiz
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
function AiCosts({ gen }: { gen: Generation }) {
  const lines = [
    gen.cost_usd !== undefined && `Génération du quiz : ${gen.cost_usd.toFixed(3)} $${gen.ms !== undefined ? ` (${Math.round(gen.ms / 1000)} s)` : ""}`,
    gen.edits_cost_usd && `Modifications par l'IA : ${gen.edits_cost_usd.toFixed(3)} $`,
    gen.finalize?.cost_usd !== undefined && `Correction des réponses ouvertes : ${gen.finalize.cost_usd.toFixed(3)} $`,
    gen.exercises_cost_usd && `Exercices : ${gen.exercises_cost_usd.toFixed(3)} $`,
  ].filter(Boolean) as string[];
  if (!lines.length) return null;
  const total = (gen.cost_usd ?? 0) + (gen.edits_cost_usd ?? 0) + (gen.finalize?.cost_usd ?? 0) + (gen.exercises_cost_usd ?? 0);
  return (
    <details className="text-xs text-neutral-500 print:hidden">
      <summary className="cursor-pointer">Coût IA de ce quiz ≈ {total.toFixed(3)} $</summary>
      <ul className="mt-1 flex flex-col gap-0.5 pl-4">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </details>
  );
}

function settingsSummary(settings: unknown, durationSeconds: number) {
  const st = (settings ?? {}) as { language?: string; difficulty?: string; item_count?: number; short_items?: number; document_ids?: string[] };
  const parts = [
    st.language && languageName(st.language),
    `${Math.round(durationSeconds / 60)} min`,
    st.item_count !== undefined && `${st.item_count} questions dont ${st.short_items ?? 0} ouverte${(st.short_items ?? 0) > 1 ? "s" : ""}`,
    st.difficulty && `difficulté ${st.difficulty}`,
    st.document_ids?.length && `${st.document_ids.length} document${st.document_ids.length > 1 ? "s" : ""}`,
  ];
  return parts.filter(Boolean).join(" · ");
}

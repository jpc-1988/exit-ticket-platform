import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, Notice } from "@/components/ui";
import { languageName } from "@/lib/i18n/languages";
import { requireTeacher } from "@/lib/teacher";
import { deleteSession } from "../../classes/[sectionId]/quiz-actions";
import { getLiveStatus } from "./actions";
import { LivePanel } from "./live-panel";
import { Results } from "./results";

// Closing a quiz grades short answers and computes tiers in this route's Server Action.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

type Objective = { key: string; label: string };
type Misconception = { option: number; misconception: string };
type Rubric = { expected: string; full_credit: string; partial_credit: string };
type Generation = { ms?: number; cost_usd?: number; has_pdf?: boolean; finalize?: { cost_usd?: number } };

export default async function SessionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase } = await requireTeacher();

  const { data: session } = await supabase
    .from("sessions")
    .select(
      "id, status, slide_from, slide_to, voice_note, join_code, objectives, error, generation, settings, duration_seconds, section:sections(id, name, course:courses(id, name)), unit:units(id, title), items(*)",
    )
    .eq("id", sessionId)
    .maybeSingle();
  if (!session?.section?.course) notFound();

  const objectives = (session.objectives as Objective[]) ?? [];
  const items = [...session.items].sort((a, b) => a.position - b.position);
  const gen = (session.generation as Generation) ?? {};
  const unverified = items.filter((i) => !i.checker_passed).length;

  let results: React.ReactNode = null;
  if (session.status === "closed") {
    const [{ data: scores }, { data: responses }, { data: students }, { data: absences }, { data: subs }] = await Promise.all([
      supabase.from("objective_scores").select("*").eq("session_id", session.id),
      supabase.from("responses").select("item_id, student_id, answer, score").in("item_id", items.map((i) => i.id)),
      supabase.from("students").select("id, first_name, last_initial").eq("section_id", session.section.id),
      supabase.from("session_absences").select("student_id").eq("session_id", session.id),
      supabase.from("submissions").select("student_id").eq("session_id", session.id),
    ]);
    results = (
      <Results
        sessionId={session.id}
        objectives={objectives}
        items={items}
        scores={scores ?? []}
        responses={responses ?? []}
        students={students ?? []}
        absentIds={(absences ?? []).map((a) => a.student_id)}
        participantIds={(subs ?? []).map((s) => s.student_id)}
        error={session.error}
        scoringCost={gen.finalize?.cost_usd}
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

      {session.status === "failed" && <Notice tone="error">La génération a échoué : {session.error}</Notice>}
      {session.status === "generating" && <Notice tone="info">Préparation en cours. Rechargez la page dans une minute.</Notice>}

      {(session.status === "ready" || session.status === "open") && (
        <Card>
          <LivePanel sessionId={session.id} initial={await getLiveStatus(session.id)} joinCode={session.join_code} />
        </Card>
      )}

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
              {unverified ? `${unverified} non validée(s) par le vérificateur · ` : "toutes validées par le vérificateur · "}
              {gen.cost_usd !== undefined && `génération ≈ ${gen.cost_usd.toFixed(3)} $ · `}
              {gen.ms !== undefined && `${Math.round(gen.ms / 1000)} s`}
            </span>
          </summary>
          {gen.has_pdf === false && (
            <div className="mt-4">
              <Notice tone="error">Généré sans PDF : seul le texte des diapositives a été lu, pas les images.</Notice>
            </div>
          )}
          <ol className="mt-4 flex flex-col gap-5">
            {items.map((it) => {
              const options = (it.options as string[] | null) ?? [];
              const misconceptions = (it.misconceptions as Misconception[] | null) ?? [];
              const rubric = it.rubric as Rubric | null;
              return (
                <li key={it.id} className="rounded-md border border-neutral-200 p-4">
                  <div className="mb-2 flex flex-wrap gap-2 text-xs">
                    <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono">{it.objective_key}</span>
                    <span className="rounded bg-neutral-100 px-2 py-0.5">{it.type === "mcq" ? "QCM" : "Réponse courte"}</span>
                    {it.is_spaced_review && <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-800">Révision</span>}
                    <span className="rounded bg-neutral-100 px-2 py-0.5">diapo {it.source_slides.join(", ")}</span>
                    {!it.checker_passed && (
                      <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800">
                        Non validée{it.checker_note ? ` : ${it.checker_note}` : ""}
                      </span>
                    )}
                  </div>
                  <p className="font-medium">
                    {it.position}. {it.prompt}
                  </p>
                  {it.type === "mcq" && (
                    <ul className="mt-2 flex flex-col gap-1 text-sm">
                      {options.map((o, i) => {
                        const correct = i === it.correct_option;
                        const m = misconceptions.find((x) => x.option === i);
                        return (
                          <li key={i} className={correct ? "font-medium text-green-800" : "text-neutral-800"}>
                            {correct ? "✓ " : "○ "}
                            {o}
                            {!correct && m && <span className="block pl-5 text-xs text-neutral-500">→ {m.misconception}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {rubric && (
                    <div className="mt-2 space-y-1 text-sm text-neutral-700">
                      <p><span className="font-medium">Attendu : </span>{rubric.expected}</p>
                      <p><span className="font-medium">Réussi : </span>{rubric.full_credit}</p>
                      <p><span className="font-medium">Partiel : </span>{rubric.partial_credit}</p>
                    </div>
                  )}
                  {it.explanation && (
                    <p className="mt-3 border-t border-neutral-100 pt-2 text-sm text-neutral-600">
                      <span className="font-medium">Explication pour l&apos;élève : </span>
                      {it.explanation}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </details>
      )}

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

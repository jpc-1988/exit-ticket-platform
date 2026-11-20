import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Card } from "@/components/ui";
import { loadEvidence, type FollowUpSummary, type RecheckLine, type StepLine } from "@/lib/follow-up";
import { requireTeacher } from "@/lib/teacher";
import { AutoRefreshWait } from "@/components/auto-refresh-wait";
import { PrintButton, SummaryButton } from "./buttons";

export const dynamic = "force-dynamic";

const TIER = { passed: "Acquis", fragile: "Fragile", not_understood: "Non acquis" } as const;

/**
 * One student, one quiz: everything they answered (quiz, practice steps,
 * re-checks) and, after two failed re-checks, a summary to prepare a
 * one-to-one. Printable.
 */
export default async function StudentReviewPage({ params }: { params: Promise<{ sessionId: string; studentId: string }> }) {
  const { sessionId, studentId } = await params;
  const { supabase } = await requireTeacher();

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
  const date = new Date(session.created_at).toLocaleDateString("fr-FR", { dateStyle: "long", timeZone: "America/New_York" });
  const summary = flag?.details as FollowUpSummary | null | undefined;
  // Written in after() right after the second failed re-check: wait for it rather than offer a button.
  const flagIsRecent = Boolean(flag && Date.parse(flag.created_at) > requestTime() - 90_000);
  const tier = result ? (result.tier_override ?? result.tier) : null;
  const status = evidence.assignment
    ? flag
      ? "deux vérifications échouées"
      : evidence.assignment.status === "completed"
        ? "exercice terminé"
        : evidence.assignment.status === "in_progress"
          ? "exercice en cours"
          : "exercice pas commencé"
    : "pas d'exercice";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 print:gap-4">
      <div>
        <Breadcrumb
          items={[
            { href: `/enseignant/classes/${session.section.id}`, label: session.section.name },
            { href: `/enseignant/sessions/${session.id}`, label: "Quiz" },
            { label: name },
          ]}
        />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">{name}</h1>
            <p className="mt-1 text-sm text-neutral-600">
              {session.section.name} · quiz du {date} · {session.unit?.title}, diapos {session.slide_from}–{session.slide_to}
            </p>
            <p className="mt-1 text-sm print:hidden">
              <Link href={`/enseignant/classes/${session.section.id}/eleves/${student.id}`} className="text-blue-800 underline underline-offset-2">
                Tout le parcours de {student.first_name} : quiz, exercices, erreurs →
              </Link>
            </p>
            <p className="mt-1 text-sm text-neutral-600">
              {evidence.score && `Quiz : ${fmt(evidence.score.correct)}/${evidence.score.total} (${Math.round(evidence.score.pct)} %)`}
              {tier && ` · ${TIER[tier]}`} · {status}
            </p>
          </div>
          <PrintButton />
        </div>
      </div>

      {flag && (
        <Card title="Où il bloque encore">
          {summary ? (
            <div className="flex flex-col gap-3 text-sm">
              <p>{summary.summary}</p>
              <p>
                <span className="font-medium">Idée qui revient : </span>
                {summary.persistent}
              </p>
              {summary.questions.length > 0 && (
                <div>
                  <p className="font-medium">Questions pour l&apos;entretien</p>
                  <ul className="mt-1 list-disc pl-5">
                    {summary.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-neutral-500 print:hidden">
                Résumé rédigé par l&apos;IA à partir des réponses ci-dessous (sans le nom de l&apos;élève).
              </p>
              <SummaryButton flagId={flag.id} label="Réécrire le résumé" />
            </div>
          ) : (
            <div className="text-sm text-neutral-600">
              {flagIsRecent ? (
                <AutoRefreshWait label="Rédaction du résumé en cours…" maxSeconds={60} />
              ) : (
                <>
                  <p>Le résumé n&apos;est pas encore prêt.</p>
                  <SummaryButton flagId={flag.id} label="Rédiger le résumé maintenant" />
                </>
              )}
            </div>
          )}
        </Card>
      )}

      <Card title={`Quiz${evidence.score ? ` · ${fmt(evidence.score.correct)}/${evidence.score.total}` : ""}`}>
        <ol className="flex flex-col gap-3 text-sm">
          {evidence.quiz.map((q) => (
            <li key={q.position} className="break-inside-avoid">
              <p>
                <span className="font-medium">Q{q.position}.</span> {q.prompt}
              </p>
              {q.type === "mcq" ? (
                <Answer options={q.options} choice={q.choice} correct={q.correct_option} />
              ) : (
                <div className="mt-1 pl-4">
                  <p>
                    <Mark ok={q.score >= 1} half={q.score > 0 && q.score < 1} /> « {q.text?.trim() || "pas de réponse"} »
                  </p>
                  {q.score < 1 && q.expected && <p className="text-neutral-500">Attendu : {q.expected}</p>}
                </div>
              )}
              {q.error && <p className="mt-0.5 pl-4 text-xs text-neutral-500">→ {q.error}</p>}
            </li>
          ))}
        </ol>
      </Card>

      {evidence.rounds.map((r) => (
        <Card key={r.round} title={`Exercice · tour ${r.round} : ${r.title}`}>
          <ol className="flex flex-col gap-3 text-sm">
            {r.steps.map((s, i) => (s.type === "explain" ? null : <StepView key={i} n={i + 1} s={s} />))}
          </ol>
          {r.steps.every((s) => s.type === "explain" || !s.done) && <p className="text-sm text-neutral-500">Pas encore commencé.</p>}
          {r.recheck && (
            <div className="mt-5 break-inside-avoid">
              <p className="text-sm font-medium">
                Vérification du tour {r.round} :{" "}
                <span className={r.recheck.passed ? "text-green-800" : "text-red-800"}>
                  {r.recheck.passed ? "réussie" : "échouée"}
                  {r.recheck.score_pct !== null && ` (${Math.round((r.recheck.score_pct / 100) * 3)}/3)`}
                </span>
              </p>
              <ol className="mt-2 flex flex-col gap-3 text-sm">
                {r.recheck.questions.map((q: RecheckLine, i) => (
                  <li key={i} className="break-inside-avoid">
                    <p>
                      <span className="font-medium">V{i + 1}.</span> {q.prompt}
                    </p>
                    <Answer options={q.options} choice={q.choice} correct={q.correct_option} />
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function StepView({ n, s }: { n: number; s: StepLine }) {
  return (
    <li className="break-inside-avoid">
      <p>
        <span className="font-medium">Étape {n}.</span> {s.prompt}
      </p>
      {!s.done ? (
        <p className="pl-4 text-neutral-500">pas faite</p>
      ) : s.type === "mcq" ? (
        <Answer options={s.options} choice={s.choice} correct={s.correct_option} />
      ) : s.type === "short" ? (
        <div className="mt-1 pl-4">
          <p>« {s.text?.trim() || "pas de réponse"} »</p>
          {s.model_answer && <p className="text-neutral-500">Modèle : {s.model_answer}</p>}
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
function Answer({ options, choice, correct }: { options: string[]; choice: number | null; correct: number | null }) {
  const ok = choice !== null && choice === correct;
  return (
    <div className="mt-1 pl-4">
      <p>
        <Mark ok={ok} /> {choice === null ? "pas de réponse" : options[choice]}
      </p>
      {!ok && correct !== null && <p className="text-neutral-500">Bonne réponse : {options[correct]}</p>}
    </div>
  );
}

function Mark({ ok, half }: { ok: boolean; half?: boolean }) {
  if (half) return <span className="font-medium text-amber-700">½</span>;
  return ok ? <span className="font-medium text-green-700">✓</span> : <span className="font-medium text-red-700">✗</span>;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

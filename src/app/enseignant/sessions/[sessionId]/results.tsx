import { Card } from "@/components/ui";
import { errorIndex } from "@/lib/errors";
import type { PracticeStatus } from "@/lib/exercises/status";
import type { Enums, Json, Tables } from "@/lib/supabase/database.types";
import { RerunScoringButton } from "./rerun-button";
import { StudentTable, type StudentRow } from "./student-table";

type Objective = { key: string; label: string };
export type ReviewLine = { position: number; prompt: string; label: string; short: string; from: string; had: number; fixed: number; still: string[]; classRate: number };
type Tier = Enums<"tier">;

const TIER_LABEL = { passed: "acquis", fragile: "fragiles", not_understood: "non acquis" } as const;
const TIER_BAR = { passed: "bg-green-600", fragile: "bg-amber-500", not_understood: "bg-red-600" } as const;

export function Results({
  sessionId,
  objectives,
  errorsCatalogue,
  items,
  results,
  legacyScored,
  objectiveScores,
  responses,
  students,
  absentIds,
  participantIds,
  error,
  practice,
  review,
}: {
  sessionId: string;
  objectives: Objective[];
  errorsCatalogue: Json;
  items: Tables<"items">[];
  results: Tables<"quiz_results">[];
  /** Closed before levels were computed on the whole quiz. */
  legacyScored: boolean;
  objectiveScores: Tables<"objective_scores">[];
  responses: { item_id: string; student_id: string; answer: Json; score: number | null; error_key: string | null }[];
  students: { id: string; first_name: string; last_initial: string }[];
  absentIds: string[];
  participantIds: string[];
  error: string | null;
  /** Each student's practice status for this quiz. */
  practice: Record<string, PracticeStatus>;
  /** Targeted review questions and what they showed. */
  review: ReviewLine[];
}) {
  const name = (id: string) => {
    const s = students.find((x) => x.id === id);
    return s ? `${s.first_name}${s.last_initial ? ` ${s.last_initial}.` : ""}` : "?";
  };
  const idx = errorIndex(errorsCatalogue, items);
  const tierOf = (r: Tables<"quiz_results">): Tier => r.tier_override ?? r.tier;
  const notJoined = students.filter((s) => !participantIds.includes(s.id) && !absentIds.includes(s.id));
  const objectiveLabel = (key?: string) => objectives.find((o) => o.key === key)?.label;

  if (error || (legacyScored && !results.length)) {
    return (
      <Card>
        {error ? (
          <p className="mb-3 text-sm text-red-800">La correction a échoué : {error}</p>
        ) : (
          <p className="mb-3 text-sm text-neutral-700">
            Ce quiz a été corrigé avec l&apos;ancienne méthode (un niveau par objectif). Recalculez pour obtenir un niveau par
            élève sur l&apos;ensemble du quiz ; les exercices suivront (un exercice déjà commencé n&apos;est pas retiré).
          </p>
        )}
        <RerunScoringButton sessionId={sessionId} label={error ? "Relancer la correction" : "Recalculer les niveaux"} />
      </Card>
    );
  }

  // ---- class: levels and errors
  const count = (t: Tier) => results.filter((r) => tierOf(r) === t).length;
  const avg = results.length ? results.reduce((s, r) => s + Number(r.score_pct), 0) / results.length : 0;
  const errorCounts = new Map<string, number>();
  for (const r of results) {
    for (const k of r.errors) errorCounts.set(k, (errorCounts.get(k) ?? 0) + 1);
  }
  const unexplained = results.filter((r) => tierOf(r) !== "passed" && !r.errors.length).length;

  const rows: StudentRow[] = results.map((r) => ({
    id: r.student_id,
    name: name(r.student_id),
    correct: Number(r.correct),
    total: r.total,
    pct: Number(r.score_pct),
    tier: tierOf(r),
    computed: r.tier,
    errors: r.errors.map((k) => ({ short: idx.short(k), label: idx.label(k) })),
    practice: practice[r.student_id] ?? null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <Card title="Résultats de la classe">
        <p className="text-sm text-neutral-600">
          {participantIds.length} élève{participantIds.length > 1 ? "s" : ""} ont répondu
          {absentIds.length > 0 && ` · ${absentIds.length} absent${absentIds.length > 1 ? "s" : ""}`}
          {notJoined.length > 0 && ` · pas de réponse : ${notJoined.map((s) => s.first_name).join(", ")}`}
          {results.length > 0 && ` · moyenne ${Math.round(avg)} %`}
        </p>

        {results.length > 0 && (
          <>
            <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-neutral-100">
              {(["passed", "fragile", "not_understood"] as const).map((t) => (
                <div key={t} className={TIER_BAR[t]} style={{ width: `${(count(t) / results.length) * 100}%` }} title={`${count(t)} ${TIER_LABEL[t]}`} />
              ))}
            </div>
            <p className="mt-1 text-xs text-neutral-600">
              {count("passed")} acquis · {count("fragile")} fragile{count("fragile") > 1 ? "s" : ""} (exercice facultatif) ·{" "}
              {count("not_understood")} non acquis (exercice obligatoire)
            </p>
          </>
        )}

        {(errorCounts.size > 0 || unexplained > 0) && (
          <div className="mt-5">
            <h3 className="text-sm font-medium">Erreurs les plus fréquentes</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-neutral-700">
              {[...errorCounts.entries()]
                .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                .map(([k, n]) => {
                  const obj = idx.objective(k);
                  return (
                    <li key={k}>
                      <span className="font-medium">
                        {n} élève{n > 1 ? "s" : ""}
                      </span>{" "}
                      : {idx.label(k)}
                      {obj && (
                        <span className="ml-2 tabular-nums tracking-wide text-xs text-neutral-400" title={objectiveLabel(obj)}>
                          {obj}
                        </span>
                      )}
                    </li>
                  );
                })}
              {unexplained > 0 && (
                <li className="text-neutral-500">
                  {unexplained} élève{unexplained > 1 ? "s" : ""} : erreurs variées, sans erreur type identifiée
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="mt-6">
          <h3 className="text-sm font-medium">Par objectif</h3>
          <p className="mt-0.5 text-xs text-neutral-500">Taux de réussite de la classe : assez de réponses pour orienter la reprise en cours, trop peu pour classer un élève.</p>
          <div className="mt-3 flex flex-col gap-4">
            {objectives.map((o) => {
              const rs = objectiveScores.filter((s) => s.objective_key === o.key);
              if (!rs.length) return null;
              const mean = rs.reduce((sum, r) => sum + Number(r.score_pct), 0) / rs.length;
              const n = items.filter((i) => i.objective_key === o.key && !i.excluded && !i.is_spaced_review).length;
              return (
                <div key={o.key}>
                  <p className="text-sm">
                    <span className="mr-2 tabular-nums tracking-wide text-xs text-neutral-400">{o.key}</span>
                    {o.label}
                  </p>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-neutral-100">
                      <div className={mean >= 80 ? "h-full bg-green-600" : mean >= 50 ? "h-full bg-amber-500" : "h-full bg-red-600"} style={{ width: `${mean}%` }} />
                    </div>
                    <span className="w-44 shrink-0 text-xs text-neutral-600">
                      {Math.round(mean)} % · {n} question{n > 1 ? "s" : ""} × {rs.length} élèves
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {review.length > 0 && (
        <Card title="Révision ciblée">
          <ul className="flex flex-col gap-3 text-sm">
            {review.map((r) => (
              <li key={r.position}>
                <p>
                  <span className="font-medium">{r.short}</span> <span className="text-neutral-500">· erreur du quiz du {r.from}</span>
                </p>
                <p className="mt-0.5 text-neutral-700">
                  {r.had > 0
                    ? `${r.fixed}/${r.had} élève${r.had > 1 ? "s" : ""} qui l'avaient répondent juste maintenant.`
                    : "Aucun élève présent aujourd'hui n'avait fait cette erreur."}
                  {r.still.length > 0 && <span className="text-red-800"> Toujours là : {r.still.join(", ")}.</span>}
                  <span className="text-neutral-500"> Classe entière : {Math.round(r.classRate * 100)} % de réussite (Q{r.position}).</span>
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Par élève">
        <StudentTable sessionId={sessionId} rows={rows} />
      </Card>

      <Card title="Par question">
        <ol className="flex flex-col gap-3 text-sm">
          {items.map((it) => {
            const rs = responses.filter((r) => r.item_id === it.id && participantIds.includes(r.student_id));
            const rate = participantIds.length
              ? participantIds.reduce((sum, sid) => sum + Number(rs.find((r) => r.student_id === sid)?.score ?? 0), 0) / participantIds.length
              : 0;
            return (
              <li key={it.id} className={`rounded-lg border p-3 ${it.excluded ? "border-amber-200 bg-amber-50/50" : "border-neutral-200"}`}>
                <div className="flex items-start justify-between gap-4">
                  <p className={it.excluded ? "text-neutral-500" : ""}>
                    <span className="font-medium">Q{it.position}.</span> {it.prompt}
                    <span className="ml-2 tabular-nums tracking-wide text-xs text-neutral-400">{it.objective_key}</span>
                    {it.is_spaced_review && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-800">Révision</span>}
                  </p>
                  <span className={`shrink-0 font-medium ${rate >= 0.8 ? "text-green-700" : rate >= 0.5 ? "text-amber-700" : "text-red-700"}`}>
                    {Math.round(rate * 100)} %
                  </span>
                </div>
                {it.type === "mcq" ? <McqError item={it} responses={rs} idx={idx} /> : <ShortError responses={rs} idx={idx} />}
                {it.excluded && <p className="mt-1 text-xs text-amber-800">Retirée du calcul : {it.exclusion_reason}</p>}
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}

type Resp = { answer: Json; score: number | null; error_key: string | null };

function McqError({ item, responses, idx }: { item: Tables<"items">; responses: Resp[]; idx: ReturnType<typeof errorIndex> }) {
  const options = (item.options as string[] | null) ?? [];
  const wrong = new Map<number, number>();
  for (const r of responses) {
    const c = (r.answer as { choice?: number }).choice;
    if (c !== undefined && c !== item.correct_option) wrong.set(c, (wrong.get(c) ?? 0) + 1);
  }
  const top = [...wrong.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const key = idx.keyOf(item, top[0]);
  return (
    <p className="mt-1 text-neutral-600">
      Erreur la plus fréquente ({top[1]} élève{top[1] > 1 ? "s" : ""}) : « {options[top[0]]} »
      {key && <span className="block text-xs text-neutral-500">→ {idx.label(key)}</span>}
    </p>
  );
}

/** Open question: a real wrong answer, quoted, from the most common error. */
function ShortError({ responses, idx }: { responses: Resp[]; idx: ReturnType<typeof errorIndex> }) {
  const wrong = responses.filter((r) => Number(r.score ?? 0) < 1 && ((r.answer as { text?: string }).text ?? "").trim());
  if (!wrong.length) return null;
  const counts = new Map<string, number>();
  for (const r of wrong) if (r.error_key) counts.set(r.error_key, (counts.get(r.error_key) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const pool = top ? wrong.filter((r) => r.error_key === top[0]) : wrong;
  // The longest answer of the group usually shows the reasoning best.
  const sample = [...pool].sort((a, b) => ((b.answer as { text: string }).text.length - (a.answer as { text: string }).text.length))[0];
  return (
    <p className="mt-1 text-neutral-600">
      {top ? `Erreur la plus fréquente (${top[1]} élève${top[1] > 1 ? "s" : ""})` : `Réponse incomplète type (${wrong.length} élève${wrong.length > 1 ? "s" : ""} sans la note entière)`} : «{" "}
      {(sample.answer as { text: string }).text.trim().slice(0, 240)} »
      {top && <span className="block text-xs text-neutral-500">→ {idx.label(top[0])}</span>}
    </p>
  );
}

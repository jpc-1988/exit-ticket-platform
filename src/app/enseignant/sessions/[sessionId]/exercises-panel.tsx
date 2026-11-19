"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import type { ExerciseContent } from "@/lib/ai/exercises";
import { publishExercises, setTier } from "./actions";

export type PanelSet = {
  id: string;
  objective_key: string;
  objective_label: string;
  tier: "fragile" | "not_understood";
  group_key: string;
  misconceptions: string[];
  minutes: number;
  checker_passed: boolean | null;
  checker_note: string | null;
  content: ExerciseContent;
  students: { name: string; status: string; round: number; rechecks: { round: number; passed: boolean | null }[] }[];
};

const TIER_LABEL = { fragile: "Fragile · facultatif", not_understood: "Non acquis · obligatoire" } as const;

/**
 * Practice for a closed quiz. Publishing starts by itself right after the
 * close and runs in batches (each call generates a few sets) until done.
 */
export function ExercisesPanel({
  sessionId,
  status,
  error,
  dueAt,
  costUsd,
  sets,
}: {
  sessionId: string;
  status: string | null;
  error: string | null;
  dueAt: string | null;
  costUsd?: number;
  sets: PanelSet[];
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const started = useRef(false);

  async function publish() {
    setRunning(true);
    setFailure(null);
    let total = 0;
    for (let guard = 0; guard < 10; guard++) {
      const res = await publishExercises(sessionId).catch(() => ({ ok: false as const, error: "Connexion interrompue." }));
      if (!res.ok) {
        setFailure(res.error);
        break;
      }
      total += res.generated;
      setMessage(res.remaining ? `${total} groupe(s) prêt(s), ${res.remaining} en cours…` : null);
      router.refresh();
      if (!res.remaining) break;
      if (res.generated === 0) {
        setFailure(res.failed.join("\n") || "Aucun progrès : réessayez.");
        break;
      }
    }
    setRunning(false);
    router.refresh();
  }

  useEffect(() => {
    if (status === "pending" || status === "generating") {
      const t = setTimeout(() => {
        if (started.current) return;
        started.current = true;
        void publish();
      }, 0);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const due = dueAt ? new Date(dueAt).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" }) : null;
  const assigned = sets.reduce((n, s) => n + s.students.length, 0);
  const completed = sets.reduce((n, s) => n + s.students.filter((x) => x.status === "completed").length, 0);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600">
        Publiés dès la clôture. {due ? `Exercices obligatoires à rendre pour ${due}.` : "Pas d'échéance fixée."}
        {assigned > 0 && ` ${completed}/${assigned} terminés.`}
        {costUsd !== undefined && costUsd > 0 && ` Génération ≈ ${costUsd.toFixed(3)} $.`}
      </p>

      {running && <Notice tone="info">{message ?? "Rédaction des exercices par groupe d'erreurs (≈ 1 à 2 minutes par lot)…"}</Notice>}
      {(failure || (status === "failed" && error)) && !running && (
        <div className="flex flex-col gap-2">
          <Notice tone="error">Certains exercices n&apos;ont pas pu être générés : {failure ?? error}</Notice>
          <div>
            <Button variant="secondary" onClick={publish}>Relancer la génération</Button>
          </div>
        </div>
      )}
      {!running && status === null && (
        <div>
          <Button variant="secondary" onClick={publish}>Générer et publier les exercices</Button>
        </div>
      )}
      {!running && sets.length === 0 && status === "done" && (
        <p className="text-sm text-neutral-600">Tous les élèves ont acquis les objectifs : aucun exercice nécessaire.</p>
      )}

      <ul className="flex flex-col gap-3">
        {sets.map((s) => (
          <li key={s.id} className="rounded-md border border-neutral-200 p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">
                <span className="mr-2 font-mono text-xs text-neutral-400">{s.objective_key}</span>
                {s.content.rounds[0]?.title}
              </p>
              <span className={`rounded px-2 py-0.5 text-xs ${s.tier === "fragile" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-800"}`}>
                {TIER_LABEL[s.tier]} · {s.minutes} min
              </span>
            </div>
            <p className="mt-1 text-neutral-600">
              {s.misconceptions.length ? `Cible : ${s.misconceptions.join(" ; ")}` : "Erreurs variées sur cet objectif"}
            </p>
            {s.checker_passed === false && <p className="mt-1 text-xs text-amber-800">Signalé par le vérificateur : {s.checker_note}</p>}
            <ul className="mt-2 flex flex-wrap gap-2">
              {s.students.map((st) => {
                const failed = st.rechecks.some((r) => r.round === 2 && r.passed === false);
                const label =
                  st.status === "completed" ? (failed ? "à revoir avec vous" : "terminé") : st.status === "in_progress" ? `en cours${st.round === 2 ? " · tour 2" : ""}` : "à faire";
                return (
                  <li
                    key={st.name}
                    className={`rounded px-2 py-0.5 text-xs ${failed ? "bg-red-50 text-red-800" : st.status === "completed" ? "bg-green-50 text-green-800" : "bg-neutral-100 text-neutral-700"}`}
                  >
                    {st.name} · {label}
                  </li>
                );
              })}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-neutral-600">Voir l&apos;exercice et le corrigé</summary>
              <div className="mt-2 flex flex-col gap-4">
                {s.content.rounds.map((r, ri) => (
                  <div key={ri} className="rounded bg-neutral-50 p-3">
                    <p className="text-xs font-medium tracking-wide text-neutral-500 uppercase">{s.content.rounds.length > 1 ? `Tour ${ri + 1} · ` : ""}{r.title}</p>
                    <p className="mt-1 whitespace-pre-line">{r.intro}</p>
                    <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5">
                      {r.steps.map((st, si) => (
                        <li key={si}>
                          <p className="whitespace-pre-line">{st.prompt}</p>
                          {st.type === "mcq" && (
                            <ul className="mt-1">
                              {(st.options ?? []).map((o, k) => (
                                <li key={k} className={k === st.correct_option ? "font-medium text-green-800" : "text-neutral-700"}>
                                  {k === st.correct_option ? "✓ " : "○ "}
                                  {o}
                                </li>
                              ))}
                            </ul>
                          )}
                          {st.type === "order" && <p className="mt-1 text-neutral-700">Ordre : {(st.items ?? []).join(" → ")}</p>}
                          {st.type === "short" && st.model_answer && <p className="mt-1 text-neutral-700">Modèle : {st.model_answer}</p>}
                        </li>
                      ))}
                    </ol>
                    {r.recheck && (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-neutral-500">Vérification</p>
                        <ol className="list-decimal pl-5">
                          {r.recheck.map((q, qi) => (
                            <li key={qi}>
                              {q.prompt} <span className="text-green-800">→ {q.options[q.correct_option]}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Teacher override of one student's level on one objective; practice follows. */
export function TierSelect({
  sessionId,
  studentId,
  objectiveKey,
  value,
  computed,
  score,
}: {
  sessionId: string;
  studentId: string;
  objectiveKey: string;
  value: "passed" | "fragile" | "not_understood";
  computed: "passed" | "fragile" | "not_understood";
  score: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const tone = value === "passed" ? "bg-green-50 text-green-800" : value === "fragile" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-800";
  return (
    <label className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs ${tone}`}>
      <select
        value={value}
        disabled={busy}
        aria-label="Niveau"
        className="bg-transparent"
        onChange={async (e) => {
          setBusy(true);
          await setTier(sessionId, studentId, objectiveKey, e.target.value as typeof value).catch(() => null);
          setBusy(false);
          router.refresh();
        }}
      >
        <option value="passed">Acquis</option>
        <option value="fragile">Fragile</option>
        <option value="not_understood">Non acquis</option>
      </select>
      <span>· {Math.round(score)} %{value !== computed ? " · modifié" : ""}{busy ? " …" : ""}</span>
    </label>
  );
}

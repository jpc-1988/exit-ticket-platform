"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { closeSession, getLiveStatus, openSession, toggleAbsent, type LiveStatus } from "./actions";

const STATE_LABEL = {
  absent: "Absent·e",
  waiting: "Pas encore entré·e",
  in_progress: "En cours",
  submitted: "Terminé",
} as const;

/**
 * Teacher-only live view (never projected; the projector uses /projection): launch, who has joined and
 * finished, success per question, absences, close.
 */
export function LivePanel({ sessionId, initial, joinCode }: { sessionId: string; initial: LiveStatus; joinCode: string | null }) {
  const router = useRouter();
  const [live, setLive] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (live.status !== "open") return;
    const t = setInterval(() => {
      getLiveStatus(sessionId).then(setLive).catch(() => null);
    }, 3000);
    return () => clearInterval(t);
  }, [live.status, sessionId]);

  const counts = {
    submitted: live.students.filter((s) => s.state === "submitted").length,
    in_progress: live.students.filter((s) => s.state === "in_progress").length,
    absent: live.students.filter((s) => s.state === "absent").length,
  };
  const present = live.students.length - counts.absent;

  function refresh() {
    startTransition(async () => {
      setLive(await getLiveStatus(sessionId));
      router.refresh();
    });
  }

  const [dueAt, setDueAt] = useState(defaultDue);

  async function close() {
    setClosing(true);
    setError(null);
    const res = await closeSession(sessionId, dueAt ? new Date(dueAt).toISOString() : null).catch(() => ({ ok: false as const, error: "Connexion interrompue. Rechargez la page." }));
    if (!res.ok) setError(res.error);
    setClosing(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-neutral-600">Code à afficher au tableau</p>
          <p className="tabular-nums tracking-wide text-5xl font-semibold tracking-widest">{joinCode}</p>
          <a href={`/projection/${sessionId}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm underline">
            Ouvrir l&apos;écran à projeter ↗
          </a>
        </div>
        {live.status === "ready" && (
          <Button onClick={() => startTransition(async () => { await openSession(sessionId); refresh(); })} disabled={pending}>
            {pending ? "…" : "Lancer le quiz"}
          </Button>
        )}
        {live.status === "open" && (
          <div className="flex flex-col items-end gap-1">
            <p className="text-sm text-neutral-600">
              {counts.submitted} terminé{counts.submitted > 1 ? "s" : ""} · {counts.in_progress} en cours · {present} présent
              {present > 1 ? "s" : ""}
            </p>
            <label className="flex items-center gap-2 text-xs text-neutral-600">
              Exercices obligatoires à rendre pour le
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="rounded border border-neutral-300 px-2 py-1 text-sm"
              />
            </label>
            <Button variant="danger" onClick={close} disabled={closing}>
              {closing ? "Correction en cours…" : "Clore le quiz et publier les exercices"}
            </Button>
          </div>
        )}
      </div>
      {closing && (
        <Notice tone="info">Correction des réponses courtes, analyse des questions et calcul des niveaux (≈ 20–60 s). Les exercices sont ensuite générés et publiés.</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      {live.status === "open" && live.items.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">Réussite par question (en direct)</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {live.items.map((i) => {
              const rate = i.correct !== null && i.answered ? i.correct / i.answered : null;
              return (
                <div key={i.id} className="rounded-lg border border-neutral-200 p-2 text-center text-xs">
                  <p className="font-medium">Q{i.position}</p>
                  <p className={rate === null ? "text-neutral-500" : rate >= 0.8 ? "text-green-700" : rate >= 0.5 ? "text-amber-700" : "text-red-700"}>
                    {rate === null ? (i.type === "short" ? "rédaction" : "—") : `${Math.round(rate * 100)} %`}
                  </p>
                  <p className="text-neutral-400">{i.answered} rép.</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">
          Élèves {live.status === "ready" && <span className="font-normal text-neutral-500">· cochez les absents avant de lancer</span>}
        </p>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {live.students.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-neutral-50">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.state === "absent"}
                  disabled={s.state === "in_progress" || s.state === "submitted" || pending}
                  onChange={(e) => startTransition(async () => { await toggleAbsent(sessionId, s.id, e.target.checked); refresh(); })}
                  aria-label={`${s.name} absent`}
                />
                <span className={s.state === "absent" ? "text-neutral-400 line-through" : ""}>{s.name}</span>
              </label>
              <span
                className={`text-xs ${s.state === "submitted" ? "text-green-700" : s.state === "in_progress" ? "text-blue-700" : "text-neutral-400"}`}
              >
                {STATE_LABEL[s.state]}
                {s.state === "in_progress" && ` · ${s.answered} rép.`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Next weekday at 08:00, local time, as a datetime-local value. */
function defaultDue() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

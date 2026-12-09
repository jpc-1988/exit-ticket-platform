"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button, Notice } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { closeSession, getLiveStatus, openSession, toggleAbsent, unblockLoginFromQuiz, type LiveStatus } from "./actions";


/**
 * Teacher-only live view (never projected; the projector uses /projection): launch, who has joined and
 * finished, success per question, absences, close.
 */
export function LivePanel({ sessionId, initial, joinCode, lang }: { sessionId: string; initial: LiveStatus; joinCode: string | null; lang: string }) {
  const all = teacherDict(lang);
  const t = all.live;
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
    const res = await closeSession(sessionId, dueAt ? new Date(dueAt).toISOString() : null).catch(() => ({ ok: false as const, error: teacherDict(lang).editor.connectionReload }));
    if (!res.ok) setError(res.error);
    setClosing(false);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-neutral-600">{t.codeToShow}</p>
          <p className="tabular-nums tracking-wide text-5xl font-semibold tracking-widest">{joinCode}</p>
          <a href={`/projection/${sessionId}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm underline">
            {t.openProjection}
          </a>
        </div>
        {live.status === "ready" && (
          <Button onClick={() => startTransition(async () => { await openSession(sessionId); refresh(); })} disabled={pending}>
            {pending ? "…" : t.launch}
          </Button>
        )}
        {live.status === "open" && (
          <div className="flex flex-col items-end gap-1">
            <p className="text-sm text-neutral-600">
              {t.counts(counts.submitted, counts.in_progress, present)}
            </p>
            <label className="flex items-center gap-2 text-xs text-neutral-600">
              {t.dueLabel}
              <input
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="border border-neutral-300 px-2 py-1 text-sm"
              />
            </label>
            <Button variant="danger" onClick={close} disabled={closing}>
              {closing ? t.grading : t.close}
            </Button>
          </div>
        )}
      </div>
      {live.loginBlocked && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 bg-red-50 px-5 py-4 text-red-900">
          <div className="max-w-3xl">
            <p className="font-bold">{all.klass.loginBlocked}</p>
            <p className="mt-1 text-sm">{all.klass.loginBlockedHint}</p>
          </div>
          <Button
            variant="danger"
            disabled={pending}
            onClick={() => startTransition(async () => { await unblockLoginFromQuiz(sessionId).catch(() => null); setLive(await getLiveStatus(sessionId)); })}
          >
            {all.klass.unblockLogin}
          </Button>
        </div>
      )}
      {closing && (
        <Notice tone="info">{t.closingInfo}</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      {live.status === "open" && live.items.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">{t.perQuestion}</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {live.items.map((i) => {
              const rate = i.correct !== null && i.answered ? i.correct / i.answered : null;
              return (
                <div key={i.id} className="border border-neutral-200 p-2 text-center text-xs">
                  <p className="font-medium">Q{i.position}</p>
                  <p className={rate === null ? "text-neutral-500" : rate >= 0.8 ? "text-green-700" : rate >= 0.5 ? "text-amber-700" : "text-red-700"}>
                    {rate === null ? (i.type === "short" ? t.writtenAnswers : "—") : `${Math.round(rate * 100)} %`}
                  </p>
                  <p className="text-neutral-500">{t.answers(i.answered)}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-sm font-medium">
          {t.students} {live.status === "ready" && <span className="font-normal text-neutral-500">{t.tickAbsent}</span>}
        </p>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {live.students.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 px-2 py-1 hover:bg-neutral-50">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={s.state === "absent"}
                  disabled={s.state === "in_progress" || s.state === "submitted" || pending}
                  onChange={(e) => startTransition(async () => { await toggleAbsent(sessionId, s.id, e.target.checked); refresh(); })}
                  aria-label={t.absentAria(s.name)}
                />
                <span className={s.state === "absent" ? "text-neutral-500 line-through" : ""}>{s.name}</span>
              </label>
              <span
                className={`text-xs ${s.state === "submitted" ? "text-green-700" : s.state === "in_progress" ? "text-blue-700" : "text-neutral-500"}`}
              >
                {t.states[s.state]}
                {s.state === "in_progress" && `, ${t.answers(s.answered)}`}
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

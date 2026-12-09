"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Notice, TAG_CLASS, TAG_TONE } from "@/components/ui";
import { FeedbackControl } from "@/components/feedback-control";
import { feedbackKey, type CurrentFeedback } from "@/lib/feedback";
import { localeOf, teacherDict } from "@/lib/i18n/teacher";
import type { ExerciseContent } from "@/lib/ai/exercises";
import { TONE_CLASS, type PracticeStatus } from "@/lib/exercises/status";
import { publishExercises, regeneratePractice, sendPractice, withholdPractice } from "./actions";

export type PanelSet = {
  id: string;
  objective_key: string;
  /** Undefined for a set covering several objectives. */
  objective_label?: string;
  tier: "fragile" | "not_understood";
  group_key: string;
  misconceptions: string[];
  minutes: number;
  checker_passed: boolean | null;
  checker_note: string | null;
  content: ExerciseContent;
  /** « Relire avant envoi »: waiting for the teacher. */
  held: boolean;
  /** The teacher chose not to send it. */
  withheld: boolean;
  students: { id: string; name: string; optional: boolean; label: string; tone: PracticeStatus["tone"] }[];
};


/**
 * Practice for a closed quiz. Publishing starts by itself right after the
 * close and runs in batches (each call generates a few sets) until done.
 */
export function ExercisesPanel({
  sessionId,
  status,
  error,
  dueAt,
  sets: allSets,
  feedback,
  lang,
}: {
  lang: string;
  /** The teacher's verdicts on the sets, by feedbackKey. */
  feedback: Record<string, CurrentFeedback>;
  sessionId: string;
  status: string | null;
  error: string | null;
  dueAt: string | null;
  sets: PanelSet[];
}) {
  const all = teacherDict(lang);
  const t = all.exercises;
  // Sets left without students (levels changed) are kept but not shown; withheld sets stay visible.
  const sets = allSets
    .filter((s) => s.students.length || s.withheld)
    .sort((a, b) => Number(b.tier === "not_understood") - Number(a.tier === "not_understood") || b.students.length - a.students.length);
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const runningRef = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);
  const heldSets = sets.filter((s) => s.held);

  async function review(setId: string | null, action: "send" | "withhold" | "rewrite") {
    setBusy(setId ?? "all");
    setFailure(null);
    const call = action === "send" ? sendPractice(sessionId, setId) : action === "withhold" ? withholdPractice(sessionId, setId!) : regeneratePractice(sessionId, setId!);
    const res = await call.catch(() => ({ ok: false as const, error: all.common.connectionLost }));
    setBusy(null);
    if (!res.ok) setFailure(res.error);
    router.refresh();
    if (res.ok && action === "rewrite") void publish();
  }

  async function publish() {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setFailure(null);
    let total = 0;
    // Batches written by this page (10 at most), and waits while the run started at close holds it (~5 min).
    for (let guard = 0, waits = 0; guard < 10 && waits < 60; ) {
      const res = await publishExercises(sessionId).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
      if (!res.ok) {
        setFailure(res.error);
        break;
      }
      if (res.busy) {
        waits++;
        await new Promise((r) => setTimeout(r, 5000));
        router.refresh();
        continue;
      }
      guard++;
      total += res.generated;
      setMessage(res.remaining ? t.progress(total, res.remaining) : null);
      router.refresh();
      if (!res.remaining) break;
      if (res.generated === 0) {
        setFailure(res.failed.join("\n") || t.noProgress);
        break;
      }
    }
    runningRef.current = false;
    setRunning(false);
    router.refresh();
  }

  useEffect(() => {
    // Also after a change of level or « Retirer du score », which set the status back to pending.
    if (status === "pending" || status === "generating") {
      const t = setTimeout(() => void publish(), 0);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const due = dueAt ? new Date(dueAt).toLocaleString(localeOf(lang), { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" }) : null;
  const mandatory = sets.flatMap((s) => s.students.filter((x) => !x.optional));
  const assigned = mandatory.length;
  const completed = mandatory.filter((x) => [all.status.done, all.status.toSee, all.status.seen].includes(x.label)).length;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-600">
        {t.summary(due, assigned ? completed : null, assigned)}
      </p>

      {running && <Notice tone="info">{message ?? t.writing}</Notice>}
      {heldSets.length > 0 && !running && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <span>{t.heldNotice(heldSets.length)}</span>
          <Button onClick={() => review(null, "send")} disabled={busy !== null}>
            {t.sendAll}
          </Button>
        </div>
      )}
      {(failure || (status === "failed" && error)) && !running && (
        <div className="flex flex-col gap-2">
          <Notice tone="error">{t.someFailed(failure ?? error ?? "")}</Notice>
          <div>
            <Button variant="secondary" onClick={publish}>{t.retry}</Button>
          </div>
        </div>
      )}
      {!running && status === null && (
        <div>
          <Button variant="secondary" onClick={publish}>{t.publish}</Button>
        </div>
      )}
      {!running && sets.length === 0 && status === "done" && (
        <p className="text-sm text-neutral-600">{t.none}</p>
      )}

      <ul className="flex flex-col gap-3">
        {sets.map((s) => (
          <li key={s.id} className="border border-neutral-200 p-4 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">
                {s.objective_label && (
                  <span className="mr-2 tabular-nums tracking-wide text-xs text-neutral-500" title={s.objective_label}>
                    {s.objective_key}
                  </span>
                )}
                {s.content.rounds[0]?.title}
              </p>
              <span className="flex flex-wrap gap-2">
                {(s.held || s.withheld) && (
                  <span className={`${TAG_CLASS} ${TAG_TONE.neutral}`}>{s.held ? t.heldTag : t.withheldTag}</span>
                )}
                <span className={`${TAG_CLASS} ${s.tier === "fragile" ? TAG_TONE.amber : TAG_TONE.red}`}>
                  {t.tierLabel[s.tier]}, {s.minutes} min
                </span>
              </span>
            </div>
            <p className="mt-1 text-neutral-600">
              {s.group_key === "plusieurs"
                ? s.misconceptions.length
                  ? t.variedMostly(s.misconceptions.join(" ; "))
                  : t.varied
                : t.target(s.misconceptions.join(" ; "))}
            </p>
            {s.checker_passed === false && <p className="mt-1 text-xs text-amber-800">{t.flagged(s.checker_note ?? "")}</p>}
            {(s.held || s.withheld) && !running && (
              <div className="mt-3 flex flex-wrap gap-2">
                {s.held && (
                  <Button onClick={() => review(s.id, "send")} disabled={busy !== null}>
                    {t.send}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => review(s.id, "rewrite")} disabled={busy !== null}>
                  {t.rewrite}
                </Button>
                {s.held && (
                  <Button variant="secondary" onClick={() => review(s.id, "withhold")} disabled={busy !== null}>
                    {t.withhold}
                  </Button>
                )}
              </div>
            )}
            <div className="mt-2">
              <FeedbackControl sessionId={sessionId} kind="exercise_set" targetId={s.id} current={feedback[feedbackKey("exercise_set", s.id)]} lang={lang} />
            </div>
            <ul className="mt-2 flex flex-wrap gap-2">
              {s.students.map((st) => (
                <li key={st.id}>
                  <Link href={`/enseignant/sessions/${sessionId}/eleves/${st.id}`} className={`${TAG_CLASS} hover:underline ${TONE_CLASS[st.tone]}`}>
                    {st.name}, {st.label}
                  </Link>
                </li>
              ))}
            </ul>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs text-neutral-600">{t.seeExercise}</summary>
              <div className="mt-2 flex flex-col gap-4">
                {s.content.rounds.map((r, ri) => (
                  <div key={ri} className="bg-wash p-3">
                    <p className="text-sm font-medium text-neutral-600">{s.content.rounds.length > 1 ? `${t.round(ri + 1)} : ` : ""}{r.title}</p>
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
                          {st.type === "order" && <p className="mt-1 text-neutral-700">{t.order} {(st.items ?? []).join(" → ")}</p>}
                          {st.type === "short" && st.model_answer && <p className="mt-1 text-neutral-700">{t.model} {st.model_answer}</p>}
                        </li>
                      ))}
                    </ol>
                    {r.recheck && (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-neutral-500">{t.recheck}</p>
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

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import type { ExerciseStep } from "@/lib/ai/exercises";
import { studentDict } from "@/lib/i18n/student";
import { finishOptional, saveProgress, submitRecheck, type RecheckResult } from "../actions";

export type QuizReviewItem = { prompt: string; answer: string; explanation: string };
type StepAnswer = { choice?: number; text?: string; order?: number[]; checked?: boolean };

/** Same shuffle on every visit, so a reload does not reorder items. */
function seededOrder(n: number, seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Never start already in the right order.
  if (n > 1 && order.every((v, i) => v === i)) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

export function ExerciseRunner({
  lang,
  assignmentId,
  round,
  mandatory,
  title,
  intro,
  steps,
  recheck,
  review,
  saved,
}: {
  lang: string;
  assignmentId: string;
  round: number;
  mandatory: boolean;
  title: string;
  intro: string;
  steps: ExerciseStep[];
  recheck: { prompt: string; options: string[] }[];
  review: QuizReviewItem[];
  saved: unknown[];
}) {
  const t = studentDict(lang);
  const router = useRouter();
  const [answers, setAnswers] = useState<StepAnswer[]>(() =>
    steps.map((s, i) => {
      const prev = (saved[i] ?? {}) as StepAnswer;
      if (s.type === "order" && !prev.order) return { ...prev, order: seededOrder(s.items?.length ?? 0, `${assignmentId}-${round}-${i}`) };
      return prev;
    }),
  );
  // Resume after the last checked step.
  const firstOpen = answers.findIndex((a) => !a.checked);
  const [phase, setPhase] = useState<number | "intro" | "recheck" | "done">(saved.length ? (firstOpen < 0 ? "recheck" : firstOpen) : "intro");
  const [rc, setRc] = useState<(number | undefined)[]>([undefined, undefined, undefined]);
  const [result, setResult] = useState<Extract<RecheckResult, { ok: true }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(i: number, patch: Partial<StepAnswer>) {
    setAnswers((prev) => prev.map((a, k) => (k === i ? { ...a, ...patch } : a)));
  }

  async function next(i: number) {
    const checked = answers.map((a, k) => (k === i ? { ...a, checked: true } : a));
    setAnswers(checked);
    saveProgress(assignmentId, round, checked).catch(() => null);
    if (i + 1 < steps.length) setPhase(i + 1);
    else if (mandatory) setPhase("recheck");
    else {
      setBusy(true);
      await finishOptional(assignmentId).catch(() => null);
      setBusy(false);
      setPhase("done");
    }
  }

  async function sendRecheck() {
    if (rc.some((c) => c === undefined)) return setError(t.answerAllRecheck);
    setBusy(true);
    setError(null);
    const res = await submitRecheck(assignmentId, rc as number[]).catch(() => ({ ok: false as const, error: t.connectionLost }));
    setBusy(false);
    if (res.ok) setResult(res);
    else setError(res.error);
  }

  const progress = typeof phase === "number" ? `${phase + 1} / ${steps.length}` : null;

  if (phase === "done") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-xl font-semibold">{t.practiceDone}</p>
        <Link href="/eleve" className="underline">{t.backHome}</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-xl font-semibold">{title}</h1>
        {progress && <span className="text-sm text-neutral-500">{progress}</span>}
      </header>

      {phase === "intro" && (
        <section className="flex flex-col gap-5">
          {review.length > 0 && (
            <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-4">
              <p className="mb-2 text-sm font-semibold">{t.quizReview}</p>
              <ul className="flex flex-col gap-3 text-sm">
                {review.map((r, i) => (
                  <li key={i}>
                    <p className="text-neutral-800">{r.prompt}</p>
                    <p className="mt-1">
                      <span className="text-neutral-500">{t.rightAnswer} </span>
                      <span className="font-medium">{r.answer}</span>
                    </p>
                    {r.explanation && <p className="mt-1 text-neutral-600">{r.explanation}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="leading-relaxed whitespace-pre-line">{intro}</p>
          <div>
            <Button onClick={() => setPhase(0)}>{t.continue}</Button>
          </div>
        </section>
      )}

      {typeof phase === "number" && (
        <Step
          key={phase}
          t={t}
          step={steps[phase]}
          answer={answers[phase]}
          onChange={(patch) => update(phase, patch)}
          onNext={() => next(phase)}
          busy={busy}
        />
      )}

      {phase === "recheck" && (
        <section className="flex flex-col gap-5">
          <div>
            <p className="font-semibold">{t.recheckTitle}</p>
            <p className="text-sm text-neutral-600">{t.recheckIntro}</p>
          </div>
          {recheck.map((q, i) => (
            <div key={i} className="rounded-lg border border-neutral-200 p-4">
              <p className="font-medium">{i + 1}. {q.prompt}</p>
              <ul className="mt-3 flex flex-col gap-2" role="radiogroup">
                {q.options.map((o, k) => {
                  const selected = rc[i] === k;
                  const key = result?.review[i]?.correct_option;
                  const tone = result
                    ? k === key
                      ? "border-green-600 bg-green-50"
                      : selected
                        ? "border-red-400 bg-red-50"
                        : "border-neutral-200"
                    : selected
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-300 hover:bg-neutral-50";
                  return (
                    <li key={k}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={!!result}
                        onClick={() => setRc((prev) => prev.map((c, j) => (j === i ? k : c)))}
                        className={`w-full rounded-md border px-4 py-3 text-left ${tone}`}
                      >
                        {o}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {result?.review[i]?.explanation && <p className="mt-3 text-sm text-neutral-700">{result.review[i].explanation}</p>}
            </div>
          ))}
          {error && <Notice tone="error">{error}</Notice>}
          {!result ? (
            <div>
              <Button onClick={sendRecheck} disabled={busy}>{busy ? "…" : t.submitRecheck}</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Notice tone={result.outcome === "passed" ? "success" : "info"}>
                {result.outcome === "passed" ? t.recheckPassed : result.outcome === "next_round" ? t.recheckRound2 : t.recheckFailed}
              </Notice>
              {result.outcome === "next_round" ? (
                <div>
                  <Button onClick={() => router.refresh()}>{t.continue}</Button>
                </div>
              ) : (
                <Link href="/eleve" className="underline">{t.backHome}</Link>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Step({
  t,
  step,
  answer,
  onChange,
  onNext,
  busy,
}: {
  t: ReturnType<typeof studentDict>;
  step: ExerciseStep;
  answer: StepAnswer;
  onChange: (patch: Partial<StepAnswer>) => void;
  onNext: () => void;
  busy: boolean;
}) {
  const [checked, setChecked] = useState(Boolean(answer.checked));
  const items = step.items ?? [];
  const order = answer.order ?? items.map((_, i) => i);

  if (step.type === "explain") {
    return (
      <section className="flex flex-col gap-5">
        <p className="leading-relaxed whitespace-pre-line">{step.prompt}</p>
        <div>
          <Button onClick={onNext} disabled={busy}>{t.continue}</Button>
        </div>
      </section>
    );
  }

  const canCheck =
    step.type === "mcq" ? answer.choice !== undefined : step.type === "short" ? Boolean(answer.text?.trim()) : true;
  const orderRight = step.type === "order" && order.every((v, i) => v === i);
  const mcqRight = step.type === "mcq" && answer.choice === step.correct_option;

  return (
    <section className="flex flex-col gap-5">
      <p className="text-lg leading-snug font-medium whitespace-pre-line">{step.prompt}</p>

      {step.type === "mcq" && (
        <ul className="flex flex-col gap-2" role="radiogroup">
          {(step.options ?? []).map((o, k) => {
            const selected = answer.choice === k;
            const tone = checked
              ? k === step.correct_option
                ? "border-green-600 bg-green-50"
                : selected
                  ? "border-red-400 bg-red-50"
                  : "border-neutral-200 text-neutral-500"
              : selected
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-300 hover:bg-neutral-50";
            return (
              <li key={k}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={checked}
                  onClick={() => onChange({ choice: k })}
                  className={`w-full rounded-md border px-4 py-3 text-left ${tone}`}
                >
                  {o}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {step.type === "short" && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t.yourAnswer}
          <textarea
            className="rounded-md border border-neutral-300 px-3 py-2 text-base font-normal"
            rows={4}
            maxLength={2000}
            disabled={checked}
            value={answer.text ?? ""}
            onChange={(e) => onChange({ text: e.target.value })}
          />
        </label>
      )}

      {step.type === "order" && (
        <div className="flex flex-col gap-2">
          {!checked && <p className="text-sm text-neutral-600">{t.orderInstructions}</p>}
          <ol className="flex flex-col gap-2">
            {order.map((itemIndex, pos) => (
              <li
                key={itemIndex}
                className={`flex items-center gap-3 rounded-md border px-3 py-2 ${checked ? (itemIndex === pos ? "border-green-600 bg-green-50" : "border-red-400 bg-red-50") : "border-neutral-300"}`}
              >
                <span className="w-5 text-sm text-neutral-500">{pos + 1}.</span>
                <span className="flex-1">{items[itemIndex]}</span>
                {!checked && (
                  <span className="flex gap-1">
                    <button
                      type="button"
                      aria-label="↑"
                      disabled={pos === 0}
                      className="rounded border border-neutral-300 px-2 disabled:opacity-30"
                      onClick={() => {
                        const o = [...order];
                        [o[pos - 1], o[pos]] = [o[pos], o[pos - 1]];
                        onChange({ order: o });
                      }}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="↓"
                      disabled={pos === order.length - 1}
                      className="rounded border border-neutral-300 px-2 disabled:opacity-30"
                      onClick={() => {
                        const o = [...order];
                        [o[pos + 1], o[pos]] = [o[pos], o[pos + 1]];
                        onChange({ order: o });
                      }}
                    >
                      ↓
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {checked && (
        <div className="rounded-md border border-neutral-200 bg-neutral-50 p-4 text-sm">
          {step.type === "mcq" && (
            <p className="font-medium">{mcqRight ? t.wellDone : t.notQuite}</p>
          )}
          {step.type === "mcq" && answer.choice !== undefined && step.option_feedback?.[answer.choice] && (
            <p className="mt-1">{step.option_feedback[answer.choice]}</p>
          )}
          {step.type === "order" && (
            <>
              <p className="font-medium">{orderRight ? t.wellDone : t.notQuite}</p>
              {!orderRight && (
                <p className="mt-1">
                  {t.correctOrder} {items.join(" → ")}
                </p>
              )}
            </>
          )}
          {step.type === "short" && step.model_answer && (
            <p>
              <span className="font-medium">{t.compareWithModel} </span>
              {step.model_answer}
            </p>
          )}
          {step.explanation && <p className="mt-2 text-neutral-700">{step.explanation}</p>}
        </div>
      )}

      <div>
        {!checked ? (
          <Button onClick={() => setChecked(true)} disabled={!canCheck}>{t.check}</Button>
        ) : (
          <Button onClick={onNext} disabled={busy}>{busy ? "…" : t.continue}</Button>
        )}
      </div>
    </section>
  );
}

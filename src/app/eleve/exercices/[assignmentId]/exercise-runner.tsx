"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Notice } from "@/components/ui";
import { Choice, Feedback, MainButton, Segments, StudentBar, choiceLetter, mainButtonClass, withoutLead, type ChoiceState } from "@/components/student-ui";
import type { ExerciseStep } from "@/lib/ai/exercises";
import { studentDict } from "@/lib/i18n/student";
import { ReadAloud } from "@/components/read-aloud";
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
  readAloud = false,
  sectionName,
}: {
  readAloud?: boolean;
  /** The class's name, shown in the top bar. */
  sectionName: string;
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
  const [rc, setRc] = useState<(number | undefined)[]>(() => recheck.map(() => undefined));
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

  if (phase === "done") {
    return (
      <>
        <StudentBar title={sectionName} />
        <div className="my-auto flex flex-col items-center gap-3 py-16 text-center">
          <span aria-hidden className="grid h-14 w-14 place-items-center bg-green-700 text-2xl text-white">✓</span>
          <p className="text-2xl font-bold">{t.practiceDone}</p>
          <Link href="/eleve" className="mt-4 font-medium text-blue-700 underline underline-offset-2">{t.backHome}</Link>
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <StudentBar title={sectionName} right={typeof phase === "number" ? t.step(phase + 1, steps.length) : undefined} />
      {typeof phase === "number" && (
        <>
          <Segments total={steps.length} current={phase} done={(k) => Boolean(answers[k]?.checked)} label={t.step(phase + 1, steps.length)} />
          <p className="mt-3 text-sm text-neutral-500">{title}</p>
        </>
      )}

      {phase === "intro" && (
        <section className="flex flex-1 flex-col">
          <h1 className="text-[22px] leading-snug font-semibold sm:text-2xl">{title}</h1>
          {review.length > 0 && (
            <div className="mt-5 border-t-[3px] border-ink pt-3">
              <p className="mb-3 font-semibold">{t.quizReview}</p>
              <ul className="flex flex-col gap-4 text-[15px] leading-relaxed">
                {review.map((r, i) => (
                  <li key={i} className={i > 0 ? "border-t border-neutral-200 pt-4" : ""}>
                    <p className="text-neutral-700">{r.prompt}</p>
                    <p className="mt-1">
                      <span className="text-neutral-500">{t.rightAnswer} </span>
                      <span className="font-medium text-green-800">{r.answer}</span>
                    </p>
                    {r.explanation && <p className="mt-1 text-neutral-600">{r.explanation}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-5 text-[17px] leading-relaxed whitespace-pre-line">{intro}</p>
          <div className="flex-1" />
          <MainButton className="mt-8" onClick={() => setPhase(0)}>{t.continue}</MainButton>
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
          readAloud={readAloud}
        />
      )}

      {phase === "recheck" && (
        <section className="flex flex-1 flex-col gap-5">
          <div>
            <h1 className="text-[22px] font-semibold">{t.recheckTitle}</h1>
            <p className="mt-1 text-neutral-600">{t.recheckIntro}</p>
          </div>
          {recheck.map((q, i) => (
            <div key={i} className="border-t border-neutral-200 pt-4">
              <p className="text-[17px] leading-snug font-medium">{q.prompt}</p>
              <div className="mt-3 flex flex-col gap-2.5" role="radiogroup" aria-label={q.prompt}>
                {q.options.map((o, k) => {
                  const selected = rc[i] === k;
                  const key = result?.review[i]?.correct_option;
                  const state: ChoiceState = result ? (k === key ? "right" : selected ? "wrong" : "dim") : selected ? "selected" : "idle";
                  return (
                    <Choice
                      key={k}
                      letter={choiceLetter(k)}
                      role="radio"
                      aria-checked={selected}
                      disabled={!!result}
                      state={state}
                      onClick={() => setRc((prev) => prev.map((c, j) => (j === i ? k : c)))}
                    >
                      {o}
                    </Choice>
                  );
                })}
              </div>
              {result?.review[i]?.explanation && <p className="mt-3 text-[15px] leading-relaxed text-neutral-700">{result.review[i].explanation}</p>}
            </div>
          ))}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex-1" />
          {!result ? (
            <MainButton onClick={sendRecheck} disabled={busy}>{busy ? "…" : t.submitRecheck}</MainButton>
          ) : (
            <div className="flex flex-col gap-4">
              <Feedback tone={result.outcome === "passed" ? "right" : "neutral"}>
                {result.outcome === "passed" ? t.recheckPassed : result.outcome === "next_round" ? t.recheckRound2 : t.recheckFailed}
              </Feedback>
              {result.outcome === "next_round" ? (
                <MainButton onClick={() => router.refresh()}>{t.continue}</MainButton>
              ) : (
                <Link href="/eleve" className={mainButtonClass}>
                  {t.backHome}
                </Link>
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
  readAloud,
}: {
  readAloud: boolean;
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
      <section className="mt-4 flex flex-1 flex-col">
        {readAloud && <ReadAloud text={step.prompt} label={t.listen} stopLabel={t.stopListening} />}
        <p className="text-[17px] leading-relaxed whitespace-pre-line">{step.prompt}</p>
        <div className="flex-1" />
        <MainButton className="mt-8" onClick={onNext} disabled={busy}>{t.continue}</MainButton>
      </section>
    );
  }

  const canCheck =
    step.type === "mcq" ? answer.choice !== undefined : step.type === "short" ? Boolean(answer.text?.trim()) : true;
  const orderRight = step.type === "order" && order.every((v, i) => v === i);
  const mcqRight = step.type === "mcq" && answer.choice === step.correct_option;
  const right = step.type === "mcq" ? mcqRight : step.type === "order" ? orderRight : null;
  const heading = right === null ? undefined : right ? t.wellDone : t.notQuite;
  const optionFeedback = step.type === "mcq" && answer.choice !== undefined ? step.option_feedback?.[answer.choice] : undefined;

  return (
    <section className="mt-2 flex flex-1 flex-col">
      <h1 className="mb-6 text-[22px] leading-snug font-semibold whitespace-pre-line sm:text-2xl">{step.prompt}</h1>
      {readAloud && (
        <ReadAloud text={[step.prompt, ...(step.options ?? []).map((o, k) => `${choiceLetter(k)}. ${o}`)].join("\n")} label={t.listen} stopLabel={t.stopListening} />
      )}

      {step.type === "mcq" && (
        <div className="flex flex-col gap-3" role="radiogroup" aria-label={step.prompt}>
          {(step.options ?? []).map((o, k) => {
            const selected = answer.choice === k;
            const state: ChoiceState = checked ? (k === step.correct_option ? "right" : selected ? "wrong" : "dim") : selected ? "selected" : "idle";
            return (
              <Choice key={k} role="radio" aria-checked={selected} letter={choiceLetter(k)} disabled={checked} state={state} onClick={() => onChange({ choice: k })}>
                {o}
              </Choice>
            );
          })}
        </div>
      )}

      {step.type === "short" && (
        <label className="flex flex-col gap-2 text-sm font-medium text-neutral-600">
          {t.yourAnswer}
          <textarea
            className="border-2 border-neutral-300 bg-white px-4 py-3 text-[17px] leading-relaxed font-normal text-neutral-900 outline-none focus:border-blue-700 disabled:bg-wash"
            rows={5}
            maxLength={2000}
            disabled={checked}
            value={answer.text ?? ""}
            onChange={(e) => onChange({ text: e.target.value })}
          />
        </label>
      )}

      {step.type === "order" && (
        <div className="flex flex-col gap-3">
          {!checked && <p className="text-neutral-600">{t.orderInstructions}</p>}
          <ol className="flex flex-col gap-2.5">
            {order.map((itemIndex, pos) => (
              <li
                key={itemIndex}
                className={`flex items-center gap-3 border-2 bg-white px-4 py-3 text-[17px] ${checked ? (itemIndex === pos ? "border-green-700 bg-green-50" : "border-amber-600 bg-amber-50") : "border-neutral-200"}`}
              >
                <span className="w-5 text-neutral-500 tabular-nums">{pos + 1}.</span>
                <span className="flex-1 leading-snug">{items[itemIndex]}</span>
                {!checked && (
                  <span className="flex gap-1.5">
                    {([-1, 1] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        aria-label={d < 0 ? "↑" : "↓"}
                        disabled={d < 0 ? pos === 0 : pos === order.length - 1}
                        className="grid h-10 w-10 place-items-center border-2 border-neutral-300 text-lg hover:border-ink disabled:opacity-25"
                        onClick={() => {
                          const o = [...order];
                          [o[pos + d], o[pos]] = [o[pos], o[pos + d]];
                          onChange({ order: o });
                        }}
                      >
                        {d < 0 ? "↑" : "↓"}
                      </button>
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {checked && (
        <div className="mt-6">
          <Feedback tone={right === null ? "neutral" : right ? "right" : "notyet"} title={heading}>
            {optionFeedback && <p>{heading ? withoutLead(optionFeedback, heading) : optionFeedback}</p>}
            {step.type === "order" && !orderRight && (
              <p>
                {t.correctOrder} {items.join(" → ")}
              </p>
            )}
            {step.type === "short" && step.model_answer && (
              <p>
                <span className="font-semibold">{t.compareWithModel} </span>
                {step.model_answer}
              </p>
            )}
            {step.explanation && <p className={`text-neutral-700 ${optionFeedback || step.type !== "mcq" ? "mt-2" : ""}`}>{step.explanation}</p>}
          </Feedback>
        </div>
      )}

      <div className="flex-1" />
      <div className="mt-8">
        {!checked ? (
          <MainButton onClick={() => setChecked(true)} disabled={!canCheck}>{t.check}</MainButton>
        ) : (
          <MainButton onClick={onNext} disabled={busy}>{busy ? "…" : t.continue}</MainButton>
        )}
      </div>
    </section>
  );
}

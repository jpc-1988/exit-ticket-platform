"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Notice } from "@/components/ui";
import { studentDict } from "@/lib/i18n/student";
import { saveAnswer, submitQuiz } from "../../actions";

type Item = { id: string; type: "mcq" | "short"; prompt: string; options: string[] };
type Answer = { choice?: number; text?: string };

export function QuizRunner({
  lang,
  sessionId,
  deadline,
  items,
  saved,
}: {
  lang: string;
  sessionId: string;
  deadline: string;
  items: Item[];
  saved: Record<string, Answer>;
}) {
  const t = studentDict(lang);
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>(saved);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(() => Math.max(0, new Date(deadline).getTime() - Date.now()));
  const [finishing, setFinishing] = useState(false);
  const textTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitted = useRef(false);
  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  async function persist(itemId: string, answer: Answer) {
    setSaveState("saving");
    const res = await saveAnswer(sessionId, itemId, answer).catch(() => ({ ok: false as const, error: t.connectionLost }));
    if (res.ok) {
      setSaveState("saved");
      setError(null);
    } else {
      setSaveState("error");
      setError(res.error);
      if ("closed" in res && res.closed) router.refresh();
    }
  }

  async function finish() {
    if (submitted.current) return;
    submitted.current = true;
    setFinishing(true);
    if (textTimer.current) clearTimeout(textTimer.current);
    // Re-save every answer once: covers saves that failed on a flaky connection.
    for (const it of items) {
      if (isAnswered(answersRef.current[it.id])) {
        await saveAnswer(sessionId, it.id, answersRef.current[it.id]).catch(() => null);
      }
    }
    await submitQuiz(sessionId).catch(() => null);
    router.refresh();
  }

  // Countdown; submit automatically at zero.
  useEffect(() => {
    const t = setInterval(() => {
      const left = Math.max(0, new Date(deadline).getTime() - Date.now());
      setRemaining(left);
      if (left === 0) {
        clearInterval(t);
        void finish();
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline]);

  const item = items[index];
  const answered = items.filter((i) => isAnswered(answers[i.id])).length;
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  function choose(choice: number) {
    const a = { choice };
    setAnswers((prev) => ({ ...prev, [item.id]: a }));
    void persist(item.id, a);
  }

  function type(text: string) {
    const a = { text };
    setAnswers((prev) => ({ ...prev, [item.id]: a }));
    if (textTimer.current) clearTimeout(textTimer.current);
    setSaveState("saving");
    textTimer.current = setTimeout(() => void persist(item.id, a), 800);
  }

  function go(next: number) {
    if (textTimer.current && item.type === "short") {
      clearTimeout(textTimer.current);
      textTimer.current = null;
      if (answers[item.id]) void persist(item.id, answers[item.id]);
    }
    setIndex(next);
  }

  if (items.length === 0) return <Notice tone="info">{t.noQuestions}</Notice>;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4 text-sm">
        <span className="text-neutral-600">
          {t.question(index + 1, items.length)}
        </span>
        <span dir="ltr" className={`font-mono text-lg ${remaining < 60_000 ? "text-red-700" : "text-neutral-800"}`} aria-live="polite">
          {minutes}:{String(seconds).padStart(2, "0")}
        </span>
      </header>

      <div className="flex gap-1" aria-hidden>
        {items.map((i, k) => (
          <button
            key={i.id}
            type="button"
            onClick={() => go(k)}
            className={`h-2 flex-1 rounded-full ${k === index ? "bg-neutral-900" : isAnswered(answers[i.id]) ? "bg-neutral-400" : "bg-neutral-200"}`}
            tabIndex={-1}
          />
        ))}
      </div>

      <section className="rounded-lg border border-neutral-200 p-5">
        <h1 className="text-lg font-medium leading-snug">{item.prompt}</h1>
        {item.type === "mcq" ? (
          <ul className="mt-4 flex flex-col gap-2" role="radiogroup">
            {item.options.map((o, k) => {
              const selected = answers[item.id]?.choice === k;
              return (
                <li key={k}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => choose(k)}
                    className={`w-full rounded-md border px-4 py-3 text-left transition ${selected ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 bg-white hover:bg-neutral-50"}`}
                  >
                    {o}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <textarea
            className="mt-4 w-full rounded-md border border-neutral-300 px-3 py-2 text-base"
            rows={4}
            maxLength={2000}
            placeholder={t.shortAnswerPlaceholder}
            value={answers[item.id]?.text ?? ""}
            onChange={(e) => type(e.target.value)}
          />
        )}
      </section>

      <p className="h-5 text-xs text-neutral-500" aria-live="polite">
        {saveState === "saving" && t.saving}
        {saveState === "saved" && t.saved}
      </p>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex items-center justify-between gap-4">
        <Button variant="secondary" onClick={() => go(index - 1)} disabled={index === 0}>
          {t.previous}
        </Button>
        {index < items.length - 1 ? (
          <Button onClick={() => go(index + 1)}>{t.next}</Button>
        ) : (
          <Button onClick={() => void finish()} disabled={finishing}>
            {finishing ? t.sending : t.finish(answered, items.length)}
          </Button>
        )}
      </div>
    </div>
  );
}

function isAnswered(a: Answer | undefined) {
  return a !== undefined && (a.choice !== undefined || Boolean(a.text?.trim()));
}

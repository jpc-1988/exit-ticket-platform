"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/ui";
import { Choice, MainButton, SecondaryButton, Segments, StudentBar, choiceLetter } from "@/components/student-ui";
import { ReadAloud } from "@/components/read-aloud";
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
  readAloud = false,
  sectionName,
}: {
  lang: string;
  /** The class's name, shown in the top bar. */
  sectionName: string;
  sessionId: string;
  deadline: string;
  readAloud?: boolean;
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
    <div className="flex flex-1 flex-col">
      <StudentBar title={sectionName} right={t.question(index + 1, items.length)} />
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <Segments
            total={items.length}
            current={index}
            done={(k) => isAnswered(answers[items[k].id])}
            label={t.question(index + 1, items.length)}
            onPick={go}
          />
        </div>
        <span
          dir="ltr"
          className={`text-base font-medium tabular-nums ${remaining < 60_000 ? "text-amber-700" : "text-neutral-600"}`}
          aria-live={remaining < 60_000 ? "polite" : "off"}
        >
          {minutes}:{String(seconds).padStart(2, "0")}
        </span>
      </div>
      <h1 className="mt-6 mb-6 text-[22px] leading-snug font-semibold sm:text-2xl">{item.prompt}</h1>
      {readAloud && (
        <ReadAloud key={item.id} text={[item.prompt, ...item.options.map((o, k) => `${choiceLetter(k)}. ${o}`)].join("\n")} label={t.listen} stopLabel={t.stopListening} />
      )}
      {item.type === "mcq" ? (
        <div className="flex flex-col gap-3" role="radiogroup" aria-label={item.prompt}>
          {item.options.map((o, k) => {
            const selected = answers[item.id]?.choice === k;
            return (
              <Choice key={k} role="radio" aria-checked={selected} letter={choiceLetter(k)} state={selected ? "selected" : "idle"} onClick={() => choose(k)}>
                {o}
              </Choice>
            );
          })}
        </div>
      ) : (
        <textarea
          className="w-full border-2 border-neutral-300 bg-white px-4 py-3 text-[17px] leading-relaxed outline-none focus:border-blue-700"
          rows={5}
          maxLength={2000}
          placeholder={t.shortAnswerPlaceholder}
          aria-label={item.prompt}
          value={answers[item.id]?.text ?? ""}
          onChange={(e) => type(e.target.value)}
        />
      )}

      <p className="mt-3 h-5 text-sm text-neutral-500" aria-live="polite">
        {saveState === "saving" && t.saving}
        {saveState === "saved" && t.saved}
      </p>
      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex-1" />
      <div className="mt-6 flex gap-3">
        {index > 0 && (
          <SecondaryButton onClick={() => go(index - 1)} className="shrink-0">
            {t.previous}
          </SecondaryButton>
        )}
        {index < items.length - 1 ? (
          <MainButton onClick={() => go(index + 1)}>{t.next}</MainButton>
        ) : (
          <MainButton onClick={() => void finish()} disabled={finishing}>
            {finishing ? t.sending : t.finish(answered, items.length)}
          </MainButton>
        )}
      </div>
    </div>
  );
}

function isAnswered(a: Answer | undefined) {
  return a !== undefined && (a.choice !== undefined || Boolean(a.text?.trim()));
}

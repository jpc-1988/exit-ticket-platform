"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { GRADES, type Grade } from "@/lib/grading-check";
import { teacherDict } from "@/lib/i18n/teacher";
import { setShortAnswerGrade } from "./actions";

export type ShortAnswerLine = {
  studentId: string;
  name: string;
  text: string;
  /** null: not graded (the grader returned nothing for it). */
  score: number | null;
  gradedBy: string | null;
  modelScore: number | null;
};

const shown = (g: number) => (g === 0.5 ? "½" : String(g));

/** « Vérifier les notes de l'IA »: confirm or change the model's grade of each open answer. */
export function ShortGrades({ sessionId, itemId, lines, lang }: { sessionId: string; itemId: string; lines: ShortAnswerLine[]; lang: string }) {
  const all = teacherDict(lang);
  const t = all.results;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!lines.length) return null;
  const ungraded = lines.filter((l) => l.score === null).length;

  async function grade(studentId: string, g: Grade) {
    setBusy(studentId);
    setError(null);
    const res = await setShortAnswerGrade(sessionId, itemId, studentId, g).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
    setBusy(null);
    if (!res.ok) setError(res.error);
    router.refresh();
  }

  return (
    <details className="mt-2 print:hidden" open={ungraded > 0}>
      <summary className="cursor-pointer text-xs font-medium text-blue-800">{t.checkGrades(lines.length)}</summary>
      {ungraded > 0 && <p className="mt-2 text-sm font-medium text-amber-800">{t.ungradedAnswers(ungraded)}</p>}
      <p className="mt-2 text-[13px] text-neutral-500">{t.checkGradesHint}</p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-800">
          {error}
        </p>
      )}
      <ul className="mt-2 flex flex-col divide-y divide-neutral-200">
        {lines.map((l) => {
          const checked = l.gradedBy === "teacher";
          const changed = checked && l.modelScore !== null && l.modelScore !== l.score;
          return (
            <li key={l.studentId} className="grid grid-cols-1 gap-x-4 gap-y-1 py-2 sm:grid-cols-[110px_minmax(0,1fr)_auto] sm:items-start">
              <span className="font-medium">{l.name}</span>
              <span className="whitespace-pre-line text-neutral-700">{l.text.trim()}</span>
              <span className="flex items-center gap-2 sm:justify-self-end">
                {changed && <span className="text-[13px] text-neutral-500">{t.aiGave(shown(l.modelScore!))}</span>}
                {checked && !changed && <span className="text-xs text-green-800">{t.checkedByYou}</span>}
                {l.score === null && <span className="text-xs font-medium text-amber-800">{t.notGradedByAi}</span>}
                <span className="inline-flex overflow-hidden border-2 border-neutral-300">
                  {GRADES.map((g) => (
                    <button
                      key={g}
                      type="button"
                      disabled={busy !== null}
                      aria-pressed={l.score === g}
                      onClick={() => grade(l.studentId, g)}
                      className={`w-9 py-1 text-sm tabular-nums disabled:opacity-50 ${
                        l.score === g ? (checked ? "bg-blue-800 text-white" : "bg-neutral-200 font-medium") : "bg-white hover:bg-neutral-50"
                      }`}
                    >
                      {shown(g)}
                    </button>
                  ))}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

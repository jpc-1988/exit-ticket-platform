"use client";

import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { studentDict } from "@/lib/i18n/student";
import { joinQuiz, type JoinState } from "./actions";

export function JoinForm({ lang, highlight = false }: { lang: string; highlight?: boolean }) {
  const t = studentDict(lang);
  const [state, action, pending] = useActionState<JoinState, FormData>(joinQuiz, {});
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="flex gap-3">
        <input
          name="code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={7}
          placeholder="123456"
          aria-label={t.quizCode}
          dir="ltr"
          className="h-14 w-full min-w-0 flex-1 rounded-2xl border-[1.5px] border-neutral-200 bg-white px-4 text-center text-2xl font-semibold tracking-[0.25em] text-neutral-900 tabular-nums outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-300"
          required
        />
        <button
          type="submit"
          disabled={pending}
          className={`h-14 shrink-0 rounded-2xl px-6 text-lg font-semibold transition-colors disabled:opacity-50 ${highlight ? "bg-white text-blue-800 hover:bg-blue-50" : "bg-blue-700 text-white hover:bg-blue-800"}`}
        >
          {pending ? "…" : t.start}
        </button>
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  );
}

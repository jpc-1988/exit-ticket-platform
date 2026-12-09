"use client";

import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { studentDict } from "@/lib/i18n/student";
import { joinQuiz, type JoinState } from "./actions";

export function JoinForm({ lang }: { lang: string }) {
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
          className="h-14 w-full min-w-0 flex-1 border-2 border-neutral-300 bg-white px-4 text-center font-mono text-2xl font-semibold tracking-[0.25em] text-ink outline-none focus:border-blue-700"
          required
        />
        <button
          type="submit"
          disabled={pending}
          className="h-14 shrink-0 bg-blue-700 px-6 text-lg font-bold text-white shadow-[0_3px_0_var(--color-blue-900)] transition-colors hover:bg-blue-800 active:translate-y-[2px] active:shadow-none disabled:opacity-50"
        >
          {pending ? "…" : t.start}
        </button>
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  );
}

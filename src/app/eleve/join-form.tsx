"use client";

import { useActionState } from "react";
import { Button, Notice } from "@/components/ui";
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
          className="w-40 rounded-md border border-neutral-300 px-3 py-2 text-center font-mono text-2xl tracking-widest"
          required
        />
        <Button type="submit" disabled={pending}>
          {pending ? "…" : t.start}
        </Button>
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  );
}

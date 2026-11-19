"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { studentDict } from "@/lib/i18n/student";
import { studentSignIn, type StudentFormState } from "./actions";

export function StudentLoginForm({ lang }: { lang: string }) {
  const t = studentDict(lang);
  const [state, action, pending] = useActionState<StudentFormState, FormData>(studentSignIn, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={lang} />
      <Field
        label={t.classCode}
        name="classCode"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="K7M2QX"
        required
      />
      <Field
        label={t.myCode}
        name="loginCode"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        hint={t.onYourCard}
        required
      />
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" disabled={pending}>
        {pending ? t.signingIn : t.enter}
      </Button>
    </form>
  );
}

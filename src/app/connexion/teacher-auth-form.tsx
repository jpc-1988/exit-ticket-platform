"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { signIn, signUp, type FormState } from "./actions";

export function TeacherAuthForm({ lang, invite = "" }: { lang: string; invite?: string }) {
  const t = teacherDict(lang).auth;
  const [mode, setMode] = useState<"signin" | "signup">(invite ? "signup" : "signin");
  const [signInState, signInAction, signingIn] = useActionState<FormState, FormData>(signIn, {});
  const [signUpState, signUpAction, signingUp] = useActionState<FormState, FormData>(signUp, {});
  const state = mode === "signin" ? signInState : signUpState;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`flex-1 rounded px-3 py-1.5 ${mode === m ? "bg-white font-medium shadow-sm" : "text-neutral-600"}`}
          >
            {m === "signin" ? t.signIn : t.signUp}
          </button>
        ))}
      </div>

      <form action={mode === "signin" ? signInAction : signUpAction} className="flex flex-col gap-4">
        <input type="hidden" name="lang" value={lang} />
        {mode === "signup" && (
          <>
            <Field
              label={t.inviteCode}
              name="invite"
              defaultValue={invite}
              autoComplete="off"
              autoCapitalize="characters"
              hint={t.inviteHint}
              required
            />
            <Field label={t.displayName} name="displayName" autoComplete="name" required />
          </>
        )}
        <Field label={t.email} name="email" type="email" autoComplete="email" required />
        <Field
          label={t.password}
          name="password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          minLength={mode === "signup" ? 10 : undefined}
          hint={mode === "signup" ? t.passwordHint : undefined}
          required
        />
        {state.error && <Notice tone="error">{state.error}</Notice>}
        {state.message && <Notice tone="info">{state.message}</Notice>}
        <Button type="submit" disabled={signingIn || signingUp}>
          {mode === "signin" ? t.signIn : t.createAccount}
        </Button>
      </form>
    </div>
  );
}

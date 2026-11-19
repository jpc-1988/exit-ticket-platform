"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { signIn, signUp, type FormState } from "./actions";

export function TeacherAuthForm() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [signInState, signInAction, signingIn] = useActionState<FormState, FormData>(signIn, {});
  const [signUpState, signUpAction, signingUp] = useActionState<FormState, FormData>(signUp, {});
  const state = mode === "signin" ? signInState : signUpState;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-1 rounded-md bg-neutral-100 p-1 text-sm">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`flex-1 rounded px-3 py-1.5 ${mode === m ? "bg-white font-medium shadow-sm" : "text-neutral-600"}`}
          >
            {m === "signin" ? "Se connecter" : "Créer un compte"}
          </button>
        ))}
      </div>

      <form action={mode === "signin" ? signInAction : signUpAction} className="flex flex-col gap-4">
        {mode === "signup" && (
          <Field label="Nom affiché" name="displayName" autoComplete="name" required />
        )}
        <Field label="Adresse e-mail" name="email" type="email" autoComplete="email" required />
        <Field
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          minLength={mode === "signup" ? 10 : undefined}
          hint={mode === "signup" ? "10 caractères minimum." : undefined}
          required
        />
        {state.error && <Notice tone="error">{state.error}</Notice>}
        {state.message && <Notice tone="info">{state.message}</Notice>}
        <Button type="submit" disabled={signingIn || signingUp}>
          {mode === "signin" ? "Se connecter" : "Créer le compte"}
        </Button>
      </form>
    </div>
  );
}

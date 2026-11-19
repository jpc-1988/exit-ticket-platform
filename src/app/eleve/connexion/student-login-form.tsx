"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { studentSignIn, type StudentFormState } from "./actions";

export function StudentLoginForm() {
  const [state, action, pending] = useActionState<StudentFormState, FormData>(studentSignIn, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field
        label="Code de la classe"
        name="classCode"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="ex. K7M2QX"
        required
      />
      <Field
        label="Mon code personnel"
        name="loginCode"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        hint="Il est écrit sur ta carte."
        required
      />
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <Button type="submit" disabled={pending}>
        {pending ? "Connexion…" : "Entrer"}
      </Button>
    </form>
  );
}

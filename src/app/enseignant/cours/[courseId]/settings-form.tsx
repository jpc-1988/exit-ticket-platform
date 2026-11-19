"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { updateCourseSettings, type SettingsState } from "../../actions";

type Defaults = {
  name: string;
  passedThreshold: number;
  fragileThreshold: number;
  quizMinutes: number;
  quizItems: number;
};

export function SettingsForm({ courseId, defaults }: { courseId: string; defaults: Defaults }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    updateCourseSettings.bind(null, courseId),
    {},
  );

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Nom du cours" name="name" defaultValue={defaults.name} required />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Seuil « acquis » (%)"
          name="passedThreshold"
          type="number"
          min={1}
          max={100}
          defaultValue={defaults.passedThreshold}
          hint="Au-dessus : rien à faire."
          required
        />
        <Field
          label="Seuil « fragile » (%)"
          name="fragileThreshold"
          type="number"
          min={0}
          max={99}
          defaultValue={defaults.fragileThreshold}
          hint="Entre les deux : exercice facultatif. En dessous : obligatoire."
          required
        />
        <Field
          label="Durée du quiz (minutes)"
          name="quizMinutes"
          type="number"
          min={1}
          max={30}
          defaultValue={defaults.quizMinutes}
          required
        />
        <Field
          label="Nombre de questions"
          name="quizItems"
          type="number"
          min={3}
          max={20}
          defaultValue={defaults.quizItems}
          required
        />
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.saved && !pending && <Notice tone="success">Réglages enregistrés.</Notice>}
      <div>
        <Button type="submit" disabled={pending}>
          Enregistrer
        </Button>
      </div>
    </form>
  );
}

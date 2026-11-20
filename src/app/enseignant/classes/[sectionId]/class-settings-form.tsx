"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { LANGUAGES, UI_LANGUAGES } from "@/lib/i18n/languages";
import { updateClassSettings, type SettingsState } from "../../actions";

export type ClassSettings = {
  language: string;
  passedThreshold: number;
  fragileThreshold: number;
  quizMinutes: number;
  quizItems: number;
  shortItems: number;
  difficulty: "accessible" | "standard" | "exigeant";
};

/** Rough time a grade 6–8 student needs: MCQ ≈ 30 s, short answer ≈ 90 s. */
export function estimatedMinutes(items: number, short: number) {
  return ((items - short) * 30 + short * 90) / 60;
}

export const DIFFICULTIES = [
  { value: "accessible", label: "Accessible", hint: "retrouver et reconnaître l'essentiel" },
  { value: "standard", label: "Standard", hint: "comprendre et expliquer" },
  { value: "exigeant", label: "Exigeant", hint: "comparer, justifier, transférer" },
] as const;

const selectClass = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base font-normal";

export function ClassSettingsForm({ sectionId, defaults }: { sectionId: string; defaults: ClassSettings }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateClassSettings.bind(null, sectionId), {});
  const [items, setItems] = useState(defaults.quizItems);
  const [short, setShort] = useState(defaults.shortItems);
  const [minutes, setMinutes] = useState(defaults.quizMinutes);
  const need = estimatedMinutes(items, short);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          Langue de travail des élèves
          <select name="language" defaultValue={defaults.language} className={selectClass}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
                {(UI_LANGUAGES as readonly string[]).includes(l.code) ? "" : " (interface en anglais)"}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-neutral-500">Interface élève, quiz et exercices.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          Difficulté par défaut
          <select name="difficulty" defaultValue={defaults.difficulty} className={selectClass}>
            {DIFFICULTIES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label} : {d.hint}
              </option>
            ))}
          </select>
        </label>
        <Field label="Durée du quiz (minutes)" name="quizMinutes" type="number" min={1} max={30} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} required />
        <Field label="Nombre de questions" name="quizItems" type="number" min={3} max={20} value={items} onChange={(e) => setItems(Number(e.target.value))} required />
        <Field
          label="Dont questions ouvertes"
          name="shortItems"
          type="number"
          min={0}
          max={5}
          value={short}
          onChange={(e) => setShort(Number(e.target.value))}
          hint="Les autres sont des QCM."
          required
        />
        <div />
        <Field label="Seuil « acquis » (%)" name="passedThreshold" type="number" min={1} max={100} defaultValue={defaults.passedThreshold} hint="Au-dessus : rien à faire." required />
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
      </div>
      {need > minutes && (
        <Notice tone="info">
          Attention : {items} questions dont {short} ouverte{short > 1 ? "s" : ""} demandent environ {Math.ceil(need)} minutes à un élève,
          pour {minutes} prévue{minutes > 1 ? "s" : ""}.
        </Notice>
      )}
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

"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { LANGUAGES, UI_LANGUAGES } from "@/lib/i18n/languages";
import { teacherDict } from "@/lib/i18n/teacher";
import { updateClassSettings, type SettingsState } from "../../actions";

export type ClassSettings = {
  language: string;
  passedThreshold: number;
  fragileThreshold: number;
  quizMinutes: number;
  quizItems: number;
  shortItems: number;
  difficulty: "accessible" | "standard" | "exigeant";
  /** « Relire avant envoi »: practice waits for the teacher. */
  reviewPractice?: boolean;
};

/** Rough time a grade 6–8 student needs: MCQ ≈ 40 s, short answer ≈ 90 s. */
export function estimatedMinutes(items: number, short: number) {
  // 40 s per multiple-choice question (reading a 50–70-word question at grade 6 pace, then choosing), 90 s per open one.
  return ((items - short) * 40 + short * 90) / 60;
}

export const DIFFICULTIES = ["accessible", "standard", "exigeant"] as const;

const selectClass = "border-2 border-neutral-300 bg-white px-3 py-2 text-base font-normal";

export function ClassSettingsForm({ sectionId, defaults, lang }: { sectionId: string; defaults: ClassSettings; lang: string }) {
  const all = teacherDict(lang);
  const t = all.settings;
  const [state, action, pending] = useActionState<SettingsState, FormData>(updateClassSettings.bind(null, sectionId), {});
  const [items, setItems] = useState(defaults.quizItems);
  const [short, setShort] = useState(defaults.shortItems);
  const [minutes, setMinutes] = useState(defaults.quizMinutes);
  const need = estimatedMinutes(items, short);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          {t.studentLanguage}
          <select name="language" defaultValue={defaults.language} className={selectClass}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
                {(UI_LANGUAGES as readonly string[]).includes(l.code) ? "" : t.englishInterface}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-neutral-500">{t.studentLanguageHint}</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
          {t.defaultDifficulty}
          <select name="difficulty" defaultValue={defaults.difficulty} className={selectClass}>
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {t.difficulties[d].label} : {t.difficulties[d].hint}
              </option>
            ))}
          </select>
        </label>
        <Field label={t.quizMinutes} name="quizMinutes" type="number" min={1} max={30} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} required />
        <Field label={t.items} name="quizItems" type="number" min={3} max={20} value={items} onChange={(e) => setItems(Number(e.target.value))} required />
        <Field
          label={t.shortItems}
          name="shortItems"
          type="number"
          min={0}
          max={5}
          value={short}
          onChange={(e) => setShort(Number(e.target.value))}
          hint={t.shortItemsHint}
          required
        />
        <div />
        <Field label={t.passedThreshold} name="passedThreshold" type="number" min={1} max={100} defaultValue={defaults.passedThreshold} hint={t.passedHint} required />
        <Field
          label={t.fragileThreshold}
          name="fragileThreshold"
          type="number"
          min={0}
          max={99}
          defaultValue={defaults.fragileThreshold}
          hint={t.fragileHint}
          required
        />
      </div>
      <label className="flex items-start gap-3 text-sm font-medium text-neutral-800">
        <input type="checkbox" name="reviewPractice" defaultChecked={defaults.reviewPractice ?? false} className="mt-0.5 h-4 w-4" />
        <span>
          {t.reviewPractice}
          <span className="block text-xs font-normal text-neutral-500">{t.reviewPracticeHint}</span>
        </span>
      </label>
      {need > minutes && (
        <Notice tone="info">
          {t.needsMoreTime(items, short, Math.ceil(need), minutes)}
        </Notice>
      )}
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.saved && !pending && <Notice tone="success">{t.saved}</Notice>}
      <div>
        <Button type="submit" disabled={pending}>
          {all.common.save}
        </Button>
      </div>
    </form>
  );
}

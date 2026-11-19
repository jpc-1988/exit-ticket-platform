"use client";

import { useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { prepareQuiz, type PrepareState } from "./quiz-actions";

type Unit = { id: string; title: string; slideCount: number };

export function PrepareQuizForm({
  sectionId,
  units,
  defaultUnitId,
  defaultFrom,
}: {
  sectionId: string;
  units: Unit[];
  defaultUnitId: string;
  defaultFrom: number;
}) {
  const [state, action, pending] = useActionState<PrepareState, FormData>(prepareQuiz.bind(null, sectionId), {});
  const [unitId, setUnitId] = useState(defaultUnitId);
  const unit = units.find((u) => u.id === unitId) ?? units[0];
  const from = Math.min(defaultFrom, unit.slideCount);

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        Unité
        <select
          name="unitId"
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
          className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-base font-normal"
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.title} ({u.slideCount} diapositives)
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-4 sm:w-72">
        <Field key={`f-${unitId}`} label="De la diapo" name="from" type="number" min={1} max={unit.slideCount} defaultValue={from} required />
        <Field
          key={`t-${unitId}`}
          label="À la diapo"
          name="to"
          type="number"
          min={1}
          max={unit.slideCount}
          defaultValue={Math.min(from + 5, unit.slideCount)}
          required
        />
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        Note sur la séance (facultatif)
        <textarea
          name="note"
          rows={2}
          maxLength={2000}
          placeholder="ex. On n'a pas fini la 14, le débat sur la 12 a pris du temps."
          className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-base font-normal"
        />
      </label>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Préparation du quiz…" : "Préparer le quiz"}
        </Button>
        {pending && <span className="text-sm text-neutral-500">1 à 2 minutes : rédaction, vérification, corrections.</span>}
      </div>
    </form>
  );
}

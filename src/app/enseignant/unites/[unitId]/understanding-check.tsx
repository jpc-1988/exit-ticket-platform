"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { checkUnderstanding, type UnderstandingState } from "./actions";

export function UnderstandingCheck({ unitId, slideCount }: { unitId: string; slideCount: number }) {
  const [state, action, pending] = useActionState<UnderstandingState, FormData>(
    checkUnderstanding.bind(null, unitId),
    { status: "idle" },
  );

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-28">
          <Field label="De la diapo" name="from" type="number" min={1} max={slideCount} defaultValue={1} required />
        </div>
        <div className="sm:w-28">
          <Field label="À la diapo" name="to" type="number" min={1} max={slideCount} defaultValue={Math.min(5, slideCount)} required />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Lecture en cours (≈ 20 s)…" : "Voir ce que l'IA comprend"}
        </Button>
      </form>

      {state.status === "error" && <Notice tone="error">{state.error}</Notice>}

      {state.status === "done" && (
        <div className="flex flex-col gap-4">
          {!state.hasPdf && (
            <Notice tone="error">Pas de PDF pour ces diapositives : l&apos;IA n&apos;a lu que le texte, pas les images.</Notice>
          )}
          <div className="rounded-md bg-neutral-50 p-4 text-sm">
            <p className="font-medium">Objectifs que l&apos;IA perçoit pour ces diapositives</p>
            <ul className="mt-1 list-disc pl-5 text-neutral-700">
              {state.result.lesson_objectives.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
          </div>
          <ol className="flex flex-col gap-3">
            {state.result.slides.map((s) => (
              <li key={s.number} className="rounded-md border border-neutral-200 p-4 text-sm">
                <p className="font-medium">Diapositive {s.number}</p>
                <p className="mt-1 text-neutral-800">{s.summary}</p>
                {s.visuals && (
                  <p className="mt-2 text-neutral-700">
                    <span className="font-medium">Images : </span>
                    {s.visuals}
                  </p>
                )}
                {s.key_ideas.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-neutral-600">
                    {s.key_ideas.map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <p className="text-xs text-neutral-500">Coût de cette vérification : ≈ {state.costUsd.toFixed(3)} $</p>
        </div>
      )}
    </div>
  );
}

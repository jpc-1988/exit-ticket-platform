"use client";

import { useActionState } from "react";
import { Button, Notice, TextArea } from "@/components/ui";
import { importStudents, type ImportState } from "../../actions";

export function RosterImportForm({ sectionId }: { sectionId: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(
    importStudents.bind(null, sectionId),
    {},
  );

  return (
    <form action={action} className="flex flex-col gap-4">
      <TextArea
        label="Un élève par ligne : prénom puis nom"
        name="roster"
        rows={8}
        placeholder={"Léa Martin\nTom Bernard\nInès D"}
        hint="Seuls le prénom et l'initiale du nom sont conservés. Un code personnel est créé pour chaque élève."
        required
      />
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.added && !pending && (
        <Notice tone="success">
          {state.added} élève{state.added > 1 ? "s ajoutés" : " ajouté"}.
        </Notice>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Ajout…" : "Ajouter"}
        </Button>
      </div>
    </form>
  );
}

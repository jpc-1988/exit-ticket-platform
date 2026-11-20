"use client";

import { useActionState } from "react";
import { Button, Notice, TextArea } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { importStudents, type ImportState } from "../../actions";

export function RosterImportForm({ sectionId, lang }: { sectionId: string; lang: string }) {
  const t = teacherDict(lang).roster;
  const [state, action, pending] = useActionState<ImportState, FormData>(
    importStudents.bind(null, sectionId),
    {},
  );

  return (
    <form action={action} className="flex flex-col gap-4">
      <TextArea
        label={t.label}
        name="roster"
        rows={8}
        placeholder={t.placeholder}
        hint={t.hint}
        required
      />
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.added && !pending && (
        <Notice tone="success">
          {t.added(state.added)}
        </Notice>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? t.adding : t.add}
        </Button>
      </div>
    </form>
  );
}

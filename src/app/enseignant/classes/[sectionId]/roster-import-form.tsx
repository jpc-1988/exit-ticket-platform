"use client";

import { useActionState, useState } from "react";
import { Button, Notice, TextArea } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { importStudents, type ImportState } from "../../actions";
import { ClassroomImport } from "./classroom-import";

export function RosterImportForm({
  sectionId,
  lang,
  classroom,
}: {
  sectionId: string;
  lang: string;
  /** Google Classroom import, when switched on (NEXT_PUBLIC_GOOGLE_CLASSROOM). */
  classroom?: { clientId: string; existing: [string, string][] };
}) {
  const t = teacherDict(lang).roster;
  const [roster, setRoster] = useState("");
  const [state, action, pending] = useActionState<ImportState, FormData>(
    async (prev, formData) => {
      const result = await importStudents(sectionId, prev, formData);
      if (result.added) setRoster("");
      return result;
    },
    {},
  );

  return (
    <div className="flex flex-col gap-4">
      {classroom && (
        <ClassroomImport clientId={classroom.clientId} lang={lang} existing={classroom.existing} onFill={setRoster} />
      )}
      <form action={action} className="flex flex-col gap-4">
        <TextArea
          label={t.label}
          name="roster"
          rows={8}
          placeholder={t.placeholder}
          hint={t.hint}
          value={roster}
          onChange={(e) => setRoster(e.target.value)}
          required
        />
        {state.error && <Notice tone="error">{state.error}</Notice>}
        {state.added && !pending && <Notice tone="success">{t.added(state.added)}</Notice>}
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? t.adding : t.add}
          </Button>
        </div>
      </form>
    </div>
  );
}

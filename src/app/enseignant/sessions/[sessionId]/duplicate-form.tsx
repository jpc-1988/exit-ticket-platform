"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { duplicateSession } from "./actions";

export function DuplicateForm({ sessionId, sections, lang }: { sessionId: string; sections: { id: string; name: string }[]; lang: string }) {
  const all = teacherDict(lang);
  const t = all.duplicate;
  const router = useRouter();
  const [target, setTarget] = useState(sections[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sections.length) return <p className="text-sm text-neutral-600">{t.noOther}</p>;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-600">
        {t.help}
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded-lg border border-neutral-300 bg-white px-3 py-2" aria-label={t.target}>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await duplicateSession(sessionId, target).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
            setBusy(false);
            if (res.ok) router.push(`/enseignant/sessions/${res.sessionId}`);
            else setError(res.error);
          }}
        >
          {busy ? t.copying : t.copy}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

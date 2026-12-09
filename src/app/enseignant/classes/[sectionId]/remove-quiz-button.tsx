"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { teacherDict } from "@/lib/i18n/teacher";
import { removeSession } from "./quiz-actions";

/** « Supprimer » next to a quiz in the class list, with an inline confirmation. */
export function RemoveQuizButton({ sessionId, sectionId, withResults, lang }: { sessionId: string; sectionId: string; withResults: boolean; lang: string }) {
  const all = teacherDict(lang);
  const t = all.removeQuiz;
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="text-xs text-neutral-500 hover:text-red-700 hover:underline" aria-label={t.aria}>
        {all.common.delete}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2 text-xs">
      <span className="text-red-800">{withResults ? t.confirmWithResults : t.confirm}</span>
      <button
        type="button"
        disabled={busy}
        className="font-medium text-red-800 underline"
        onClick={async () => {
          setBusy(true);
          const res = await removeSession(sessionId, sectionId).catch(() => ({ ok: false, error: all.common.connectionLost }));
          setBusy(false);
          if (!res.ok) setError(res.error ?? all.common.failed);
          else router.refresh();
        }}
      >
        {busy ? "…" : t.yes}
      </button>
      <button type="button" className="text-neutral-600 underline" onClick={() => setAsking(false)}>
        {t.no}
      </button>
      {error && <span className="text-red-800">{error}</span>}
    </span>
  );
}

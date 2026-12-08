"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { setRemovedFromScore } from "../../feedback-actions";
import { teacherDict } from "@/lib/i18n/teacher";

/** « Retirer du score » on a question of a closed quiz, or « Remettre » for one the teacher removed. */
export function RemoveFromScore({ sessionId, itemId, removed, lang }: { sessionId: string; itemId: string; removed: boolean; lang: string }) {
  const all = teacherDict(lang);
  const t = all.feedback;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="print:hidden">
      <button
        type="button"
        disabled={busy}
        title={t.removeHint}
        className="text-xs text-blue-800 underline underline-offset-2 hover:text-blue-950 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await setRemovedFromScore(sessionId, itemId, !removed).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
          setBusy(false);
          if (!res.ok) setError(res.error);
          router.refresh();
        }}
      >
        {busy ? t.recomputing : removed ? t.restore : t.remove}
      </button>
      {error && (
        <span role="alert" className="ml-2 text-xs text-red-800">
          {error}
        </span>
      )}
    </span>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { rewriteBrief } from "@/app/enseignant/brief-actions";
import { teacherDict } from "@/lib/i18n/teacher";

export function BriefRewriteButton({ sessionId, label, lang }: { sessionId: string; label?: string; lang: string }) {
  const t = teacherDict(lang).common;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="print:hidden">
      <button
        type="button"
        disabled={busy}
        className="text-sm text-blue-700 underline underline-offset-2 hover:text-blue-900 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await rewriteBrief(sessionId).catch(() => ({ ok: false, error: t.connectionLost }));
          if (!res.ok) setError(res.error ?? t.failed);
          setBusy(false);
          router.refresh();
        }}
      >
        {busy ? t.writing : (label ?? t.rewrite)}
      </button>
      {error && <p className="mt-1 text-xs text-red-800">{error}</p>}
    </div>
  );
}

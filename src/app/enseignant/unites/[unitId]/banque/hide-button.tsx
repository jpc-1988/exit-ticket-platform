"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { teacherDict } from "@/lib/i18n/teacher";
import { setBankHidden } from "./actions";

/** « Masquer » / « Réafficher » a question of the bank. */
export function HideButton({ unitId, groupKey, hidden, lang }: { unitId: string; groupKey: string; hidden: boolean; lang: string }) {
  const all = teacherDict(lang);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="shrink-0">
      <button
        type="button"
        disabled={busy}
        className="text-xs text-blue-700 underline underline-offset-2 hover:text-blue-950 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await setBankHidden(unitId, groupKey, !hidden).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
          setBusy(false);
          if (!res.ok) setError(res.error ?? all.bank.hideFailed);
          router.refresh();
        }}
      >
        {hidden ? all.bank.unhide : all.bank.hide}
      </button>
      {error && (
        <span role="alert" className="ml-2 text-xs text-red-800">
          {error}
        </span>
      )}
    </span>
  );
}

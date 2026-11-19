"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { rewriteBrief } from "@/app/enseignant/brief-actions";

export function BriefRewriteButton({ sessionId, label = "Réécrire" }: { sessionId: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="print:hidden">
      <button
        type="button"
        disabled={busy}
        className="text-xs text-neutral-500 underline hover:text-neutral-900 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          setError(null);
          const res = await rewriteBrief(sessionId).catch(() => ({ ok: false, error: "Connexion interrompue." }));
          if (!res.ok) setError(res.error ?? "Échec.");
          setBusy(false);
          router.refresh();
        }}
      >
        {busy ? "Rédaction…" : label}
      </button>
      {error && <p className="mt-1 text-xs text-red-800">{error}</p>}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { removeSession } from "./quiz-actions";

/** « Supprimer » next to a quiz in the class list, with an inline confirmation. */
export function RemoveQuizButton({ sessionId, sectionId, withResults }: { sessionId: string; sectionId: string; withResults: boolean }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="text-xs text-neutral-400 hover:text-red-700 hover:underline" aria-label="Supprimer ce quiz">
        Supprimer
      </button>
    );
  }
  return (
    <span className="flex items-center gap-2 text-xs">
      <span className="text-red-800">{withResults ? "Supprimer, résultats et exercices compris ?" : "Supprimer ?"}</span>
      <button
        type="button"
        disabled={busy}
        className="font-medium text-red-800 underline"
        onClick={async () => {
          setBusy(true);
          const res = await removeSession(sessionId, sectionId).catch(() => ({ ok: false, error: "Connexion interrompue." }));
          setBusy(false);
          if (!res.ok) setError(res.error ?? "Échec.");
          else router.refresh();
        }}
      >
        {busy ? "…" : "Oui"}
      </button>
      <button type="button" className="text-neutral-600 underline" onClick={() => setAsking(false)}>
        Non
      </button>
      {error && <span className="text-red-800">{error}</span>}
    </span>
  );
}

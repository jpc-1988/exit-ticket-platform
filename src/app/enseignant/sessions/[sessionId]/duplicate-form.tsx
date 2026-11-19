"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { duplicateSession } from "./actions";

export function DuplicateForm({ sessionId, sections }: { sessionId: string; sections: { id: string; name: string }[] }) {
  const router = useRouter();
  const [target, setTarget] = useState(sections[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!sections.length) return <p className="text-sm text-neutral-600">Aucune autre classe dans ce niveau.</p>;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-neutral-600">
        Copie les mêmes questions dans une autre classe, prêtes à lancer avec leur propre code. Aucun coût d&apos;IA.
        Les élèves des deux classes peuvent se passer les questions ; régénérer un quiz évite ce risque.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-2" aria-label="Classe cible">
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
            const res = await duplicateSession(sessionId, target).catch(() => ({ ok: false as const, error: "Connexion interrompue." }));
            setBusy(false);
            if (res.ok) router.push(`/enseignant/sessions/${res.sessionId}`);
            else setError(res.error);
          }}
        >
          {busy ? "Copie…" : "Copier dans cette classe"}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

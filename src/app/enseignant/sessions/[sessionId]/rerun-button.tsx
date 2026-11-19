"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { rerunScoring } from "./actions";

export function RerunScoringButton({ sessionId }: { sessionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await rerunScoring(sessionId).catch(() => ({ ok: false as const, error: "Connexion interrompue." }));
            if (!res.ok) setError(res.error);
            setBusy(false);
            router.refresh();
          }}
        >
          {busy ? "Correction en cours…" : "Relancer la correction"}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

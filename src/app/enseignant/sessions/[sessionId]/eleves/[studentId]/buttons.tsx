"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { writeSummary } from "./actions";

export function PrintButton() {
  return (
    <Button variant="secondary" onClick={() => window.print()} className="print:hidden">
      Imprimer / PDF
    </Button>
  );
}

export function SummaryButton({ flagId, label }: { flagId: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2 print:hidden">
      <div>
        <Button
          variant="link"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await writeSummary(flagId).catch(() => ({ ok: false, error: "Connexion interrompue." }));
            if (!res.ok) setError(res.error ?? "Échec.");
            setBusy(false);
            router.refresh();
          }}
        >
          {busy ? "Rédaction…" : label}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

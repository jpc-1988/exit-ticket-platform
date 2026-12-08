"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { writeSummary } from "@/app/enseignant/sessions/[sessionId]/eleves/[studentId]/actions";
import { teacherDict } from "@/lib/i18n/teacher";

export function PrintButton({ label }: { label: string }) {
  return (
    <Button variant="secondary" onClick={() => window.print()} className="print:hidden">
      {label}
    </Button>
  );
}

export function SummaryButton({ flagId, label, lang }: { flagId: string; label: string; lang: string }) {
  const t = teacherDict(lang).common;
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
            const res = await writeSummary(flagId).catch(() => ({ ok: false, error: t.connectionLost }));
            if (!res.ok) setError(res.error ?? t.failed);
            setBusy(false);
            router.refresh();
          }}
        >
          {busy ? t.writing : label}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";
import { rerunScoring } from "./actions";

export function RerunScoringButton({ sessionId, label, lang }: { sessionId: string; label?: string; lang: string }) {
  const all = teacherDict(lang);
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
            const res = await rerunScoring(sessionId).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
            if (!res.ok) setError(res.error);
            setBusy(false);
            router.refresh();
          }}
        >
          {busy ? all.live.grading : (label ?? all.results.rerun)}
        </Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { PrepProgress } from "@/lib/ai/prepare";
import { teacherDict } from "@/lib/i18n/teacher";
import { advancePreparation, preparationProgress, restartPreparation } from "./actions";

/**
 * Follows the quiz preparation and drives it: each call advances the steps
 * as far as one request allows (or, if the background run holds them, just
 * reports). A cut connection is retried; the page refreshes when it's ready.
 */
export function PreparationPanel({ sessionId, initial, lang }: { sessionId: string; initial: PrepProgress; lang: string }) {
  const t = teacherDict(lang).prep;
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [restarting, startRestart] = useTransition();

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (p.status !== "generating") return;
    // One loop per mount. A remount (React's dev double-mount, or the panel shown again) starts
    // a fresh loop after the cleanup stopped the old one; a shared "running" flag would leave none.
    let stop = false;
    (async () => {
      let lastCall = 0;
      while (!stop) {
        let next: PrepProgress | null = null;
        // Drive the steps at most every few seconds; poll in between (cheap).
        if (Date.now() - lastCall > 8_000) {
          lastCall = Date.now();
          next = await advancePreparation(sessionId).catch(() => null);
        } else {
          next = await preparationProgress(sessionId).catch(() => null);
        }
        if (stop) return;
        if (next) setP(next);
        if (next && next.status !== "generating") {
          router.refresh();
          return;
        }
        await new Promise((r) => setTimeout(r, 2_500));
      }
    })();
    return () => {
      stop = true;
    };
  }, [p.status, sessionId, router]);

  const seconds = p.startedAt ? Math.max(0, Math.round((now - Date.parse(p.startedAt)) / 1000)) : null;

  if (p.status === "failed") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-red-800">{t.stopped(p.error ?? "")}</p>
        <div>
          <Button
            type="button"
            disabled={restarting}
            onClick={() =>
              startRestart(async () => {
                await restartPreparation(sessionId);
                setP({ ...p, status: "generating", error: null });
              })
            }
          >
            {restarting ? t.resuming : t.resume}
          </Button>
          <p className="mt-1 text-[13px] text-neutral-500">{t.kept}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 text-sm" role="status" aria-live="polite">
      <ol className="flex flex-col gap-1.5">
        {p.steps.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            {s.state === "done" ? (
              <span className="inline-block w-4 text-center font-medium text-green-700" aria-hidden="true">
                ✓
              </span>
            ) : s.state === "active" ? (
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" aria-hidden="true" />
            ) : (
              <span className="inline-block w-4 text-center text-neutral-400" aria-hidden="true">
                ·
              </span>
            )}
            <span className={s.state === "todo" ? "text-neutral-400" : s.state === "active" ? "font-medium" : "text-neutral-700"}>{s.label}</span>
          </li>
        ))}
      </ol>
      <p className="text-[13px] text-neutral-500">
        {seconds !== null && `${t.elapsed(Math.floor(seconds / 60), seconds % 60)}. `}
        {t.expected}
        {p.retrying && ` ${t.retried}`}
      </p>
    </div>
  );
}

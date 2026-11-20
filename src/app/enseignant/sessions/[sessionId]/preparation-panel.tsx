"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { PrepProgress } from "@/lib/ai/prepare";
import { advancePreparation, preparationProgress, restartPreparation } from "./actions";

/**
 * Follows the quiz preparation and drives it: each call advances the steps
 * as far as one request allows (or, if the background run holds them, just
 * reports). A cut connection is retried; the page refreshes when it's ready.
 */
export function PreparationPanel({ sessionId, initial }: { sessionId: string; initial: PrepProgress }) {
  const router = useRouter();
  const [p, setP] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [restarting, startRestart] = useTransition();
  const running = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (p.status !== "generating" || running.current) return;
    running.current = true;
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
    })().finally(() => {
      running.current = false;
    });
    return () => {
      stop = true;
    };
  }, [p.status, sessionId, router]);

  const seconds = p.startedAt ? Math.max(0, Math.round((now - Date.parse(p.startedAt)) / 1000)) : null;

  if (p.status === "failed") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-red-800">La préparation s&apos;est arrêtée : {p.error}</p>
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
            {restarting ? "Reprise…" : "Reprendre la préparation"}
          </Button>
          <p className="mt-1 text-xs text-neutral-500">Ce qui est déjà fait est gardé.</p>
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
      <p className="text-xs text-neutral-500">
        {seconds !== null && `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s · `}
        Environ 1 à 2 minutes. Vous pouvez quitter la page et revenir : la préparation reprend où elle en était.
        {p.retrying && " Un appel a été relancé automatiquement."}
      </p>
    </div>
  );
}

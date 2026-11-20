"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A spinner while something is written on the server (in after()): the page
 * refreshes itself every few seconds and the text appears when it is ready.
 * Gives up after `maxSeconds` and says so.
 */
export function AutoRefreshWait({ label, everySeconds = 4, maxSeconds = 120 }: { label: string; everySeconds?: number; maxSeconds?: number }) {
  const router = useRouter();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (elapsed >= maxSeconds) return;
    const t = setTimeout(() => {
      setElapsed((e) => e + everySeconds);
      router.refresh();
    }, everySeconds * 1000);
    return () => clearTimeout(t);
  }, [elapsed, everySeconds, maxSeconds, router]);

  if (elapsed >= maxSeconds) {
    return <p className="text-sm text-neutral-600">C&apos;est plus long que prévu : rechargez la page dans un moment.</p>;
  }
  return (
    <p className="flex items-center gap-2 text-sm text-neutral-600" role="status" aria-live="polite">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700" aria-hidden="true" />
      {label}
    </p>
  );
}

"use client";

import { useEffect, useState } from "react";
import { isRtl } from "@/lib/i18n/languages";
import { studentDict } from "@/lib/i18n/student";
import { getLiveStatus } from "../../enseignant/sessions/[sessionId]/actions";

export function ProjectionView({
  sessionId,
  joinCode,
  className,
  classCode,
  loginUrl,
  minutes,
  lang,
}: {
  sessionId: string;
  joinCode: string | null;
  className: string;
  classCode: string;
  loginUrl: string;
  minutes: number;
  lang: string;
}) {
  const t = studentDict(lang);
  const [counts, setCounts] = useState({ joined: 0, done: 0, present: 0, status: "ready" });

  useEffect(() => {
    let stop = false;
    async function tick() {
      const live = await getLiveStatus(sessionId).catch(() => null);
      if (!live || stop) return;
      // Counts only: the projected screen never shows names or results.
      const present = live.students.filter((s) => s.state !== "absent").length;
      setCounts({
        joined: live.students.filter((s) => s.state === "in_progress" || s.state === "submitted").length,
        done: live.students.filter((s) => s.state === "submitted").length,
        present,
        status: live.status,
      });
    }
    tick();
    const t = setInterval(tick, 3000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [sessionId]);

  const closed = counts.status === "closed";

  return (
    <main lang={lang} dir={isRtl(lang) ? "rtl" : undefined} className="flex min-h-screen flex-col items-center justify-center gap-10 bg-white px-6 text-center">
      <p className="text-2xl text-neutral-500">{className}</p>
      {closed ? (
        <p className="text-6xl font-semibold">{t.projOver}</p>
      ) : (
        <>
          <div>
            <p className="text-2xl text-neutral-600">{t.projQuizCode}</p>
            <p dir="ltr" className="tabular-nums tracking-wide text-[9rem] leading-none font-bold tracking-[0.15em]">{joinCode}</p>
          </div>
          <p className="text-2xl text-neutral-600">
            {counts.status === "open" ? `${t.projStarted(counts.joined, counts.present)} · ${t.projDone(counts.done)}` : t.projStartingSoon}
          </p>
          <p className="text-xl text-neutral-500">{t.projPace(minutes)}</p>
        </>
      )}
      <p className="mt-6 text-lg text-neutral-400">
        {loginUrl} · {t.projClassCode} <span className="tabular-nums tracking-wide text-neutral-600">{classCode}</span>
      </p>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";

export type OpeningSlide = { point: string; prompt: string; ref: string };

/** Arrow keys or buttons to move; « PDF » prints one landscape page per slide. */
export function OpeningSlides({
  className,
  lang,
  rtl,
  slides,
  labels,
}: {
  className: string;
  lang: string;
  rtl: boolean;
  slides: OpeningSlide[];
  /** Toolbar in the teacher's language (slide references come in the class language). */
  labels: { fullscreen: string; pdf: string };
}) {
  const [i, setI] = useState(0);
  const go = (d: number) => setI((k) => Math.min(slides.length - 1, Math.max(0, k + d)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) go(1);
      if (["ArrowLeft", "PageUp"].includes(e.key)) go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-dvh bg-paper print:bg-white">
      <style>{`@media print { @page { size: A4 landscape; margin: 0; } }`}</style>

      <div className="flex items-center justify-between gap-4 px-6 py-3 text-sm text-neutral-600 print:hidden">
        <span>
          {className}, {i + 1} / {slides.length}
        </span>
        <span className="flex items-center gap-2">
          <button type="button" onClick={() => go(-1)} disabled={i === 0} className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 disabled:opacity-30">
            ←
          </button>
          <button type="button" onClick={() => go(1)} disabled={i === slides.length - 1} className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 disabled:opacity-30">
            →
          </button>
          <button
            type="button"
            onClick={() => document.documentElement.requestFullscreen?.().catch(() => null)}
            className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5"
          >
            {labels.fullscreen}
          </button>
          <button type="button" onClick={() => window.print()} className="rounded-lg bg-blue-700 px-3 py-1.5 font-medium text-white hover:bg-blue-800">
            {labels.pdf}
          </button>
        </span>
      </div>

      {slides.map((s, k) => (
        <section
          key={k}
          lang={lang}
          dir={rtl ? "rtl" : undefined}
          className={`${k === i ? "flex" : "hidden"} mx-auto aspect-video max-h-[calc(100dvh-60px)] w-full max-w-[min(100vw,calc((100dvh-60px)*16/9))] flex-col justify-between bg-white px-[6%] py-[5%] print:flex print:h-[210mm] print:max-h-none print:w-[297mm] print:max-w-none print:break-after-page`}
        >
          <p className="text-[clamp(14px,1.6vw,22px)] font-medium text-blue-800 print:text-[18px]">{s.point}</p>
          <p className="text-[clamp(26px,3.6vw,56px)] leading-tight font-semibold text-neutral-900 print:text-[40px]">{s.prompt}</p>
          <p className="text-[clamp(13px,1.3vw,18px)] text-neutral-500 print:text-[15px]">
            {s.ref}
          </p>
        </section>
      ))}
    </div>
  );
}

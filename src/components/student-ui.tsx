import type { ComponentProps } from "react";

/*
 * Student screens: one thing at a time, large targets, calm colours.
 * Right = green, "not yet" = amber (never red: formative, low stakes).
 */

/** Thin segmented bar instead of "3 / 8" (which wrapped on phones). */
export function Segments({
  total,
  current,
  done,
  label,
  onPick,
}: {
  total: number;
  current: number;
  /** Which segments are done (answered / checked). */
  done: (i: number) => boolean;
  label: string;
  onPick?: (i: number) => void;
}) {
  return (
    <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={current + 1} aria-label={label}>
      {Array.from({ length: total }, (_, i) => {
        const tone = i === current ? "bg-blue-700" : done(i) ? "bg-blue-700/45" : "bg-neutral-200";
        return onPick ? (
          <button key={i} type="button" tabIndex={-1} aria-hidden onClick={() => onPick(i)} className={`h-1.5 flex-1 rounded-full ${tone}`} />
        ) : (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${tone}`} />
        );
      })}
    </div>
  );
}

export type ChoiceState = "idle" | "selected" | "right" | "wrong" | "dim";

/** One answer option: a large card with a round mark. */
export function Choice({ state, children, ...props }: ComponentProps<"button"> & { state: ChoiceState }) {
  const box = {
    idle: "border-neutral-200 bg-white hover:border-neutral-400",
    selected: "border-blue-700 bg-blue-50 ring-1 ring-blue-700",
    right: "border-green-700 bg-green-50",
    wrong: "border-amber-600 bg-amber-50",
    dim: "border-neutral-200 bg-white text-neutral-500",
  }[state];
  const mark = {
    idle: "border-neutral-300",
    selected: "border-blue-700 bg-blue-700 text-white",
    right: "border-green-700 bg-green-700 text-white",
    wrong: "border-amber-600 text-amber-700",
    dim: "border-neutral-200",
  }[state];
  return (
    <button
      type="button"
      className={`flex w-full items-start gap-3.5 rounded-2xl border-[1.5px] px-4 py-4 text-left text-[17px] leading-snug transition-colors sm:text-lg ${box}`}
      {...props}
    >
      <span aria-hidden className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-[1.5px] text-sm font-bold ${mark}`}>
        {state === "right" ? "✓" : state === "selected" ? "•" : state === "wrong" ? "•" : ""}
      </span>
      <span>{children}</span>
    </button>
  );
}

/** Feedback after checking: a quiet panel with a coloured edge. */
export function Feedback({ tone, title, children }: { tone: "right" | "notyet" | "neutral"; title?: string; children?: React.ReactNode }) {
  const edge = { right: "border-green-700", notyet: "border-amber-600", neutral: "border-blue-700" }[tone];
  const head = { right: "text-green-800", notyet: "text-amber-800", neutral: "text-blue-800" }[tone];
  return (
    <div className={`rounded-r-2xl border-l-4 bg-white px-5 py-4 text-[17px] leading-relaxed ${edge}`} role="status">
      {title && <p className={`mb-1 font-semibold ${head}`}>{title}</p>}
      {children}
    </div>
  );
}

/** The one main action of a student screen: wide, at the bottom, easy to reach. */
export function MainButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      className={`h-14 w-full rounded-2xl bg-blue-700 px-6 text-lg font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-45 ${className}`}
      {...props}
    />
  );
}

export function SecondaryButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      className={`h-14 rounded-2xl border-[1.5px] border-neutral-300 bg-white px-5 text-lg font-medium text-neutral-800 transition-colors hover:border-neutral-400 disabled:opacity-40 ${className}`}
      {...props}
    />
  );
}

/** Page frame: a narrow column; the main action sits at the bottom of the screen. */
export function StudentFrame({ lang, dir, children }: { lang: string; dir?: "rtl"; children: React.ReactNode }) {
  return (
    <main lang={lang} dir={dir} className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 pt-6 pb-8">
      {children}
    </main>
  );
}

/** Drop a heading the feedback text already starts with (« Pas tout à fait. Pas tout à fait. … »). */
export function withoutLead(text: string, lead: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[.!?\s]+$/u, "").trim();
  const t = text.trim();
  if (norm(t).startsWith(norm(lead))) return t.slice(lead.replace(/[.!?\s]+$/u, "").length).replace(/^[\s.!?,:;—–-]+/u, "");
  return t;
}

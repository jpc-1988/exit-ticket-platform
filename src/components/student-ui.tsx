import type { ComponentProps } from "react";

/*
 * Student screens: one thing at a time, large targets, square corners.
 * An ink top bar (class name, progress), lettered answer cards, one main
 * button at the bottom. Right = green, "not yet" = amber (never red:
 * formative, low stakes).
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
        const tone = i === current ? "bg-blue-700" : done(i) ? "bg-blue-700/55" : "bg-neutral-200";
        return onPick ? (
          // Mouse shortcut only (keyboard users have Précédente / Suivante): not a control inside the progress bar.
          <span key={i} aria-hidden onClick={() => onPick(i)} className={`h-2 flex-1 cursor-pointer ${tone}`} />
        ) : (
          <span key={i} className={`h-2 flex-1 ${tone}`} />
        );
      })}
    </div>
  );
}

export type ChoiceState = "idle" | "selected" | "right" | "wrong" | "dim";

/** A, B, C, D… so the teacher can say "answer C" out loud in class. */
export function choiceLetter(k: number) {
  return String.fromCharCode(65 + k);
}

/**
 * One answer option: a large square card with its letter on the left. The
 * letter becomes ✓ on green when right, and stays a letter on amber when
 * « pas encore ». Never red.
 */
export function Choice({ state, letter, children, ...props }: ComponentProps<"button"> & { state: ChoiceState; letter: string }) {
  const box = {
    idle: "border-neutral-300 bg-white hover:border-ink",
    selected: "border-blue-700 bg-blue-50",
    right: "border-green-700 bg-green-50",
    wrong: "border-amber-600 bg-amber-50",
    dim: "border-neutral-200 bg-white text-neutral-500",
  }[state];
  const mark = {
    idle: "border-2 border-neutral-300 bg-white text-ink",
    selected: "bg-blue-700 text-white",
    right: "bg-green-700 text-white",
    wrong: "bg-amber-700 text-white",
    dim: "border-2 border-neutral-200 bg-white text-neutral-500",
  }[state];
  return (
    <button
      type="button"
      className={`flex w-full items-start gap-3.5 border-2 px-4 py-3.5 text-left text-[17px] leading-snug transition-colors sm:text-lg ${box}`}
      {...props}
    >
      <span aria-hidden className={`grid h-7 w-7 shrink-0 place-items-center text-[15px] font-bold ${mark}`}>
        {state === "right" ? "✓" : letter}
      </span>
      <span className="pt-0.5">{children}</span>
    </button>
  );
}

/** Feedback after checking: a tinted block with a bold coloured first line. */
export function Feedback({ tone, title, children }: { tone: "right" | "notyet" | "neutral"; title?: string; children?: React.ReactNode }) {
  const bg = { right: "bg-green-50", notyet: "bg-amber-50", neutral: "bg-blue-50" }[tone];
  const head = { right: "text-green-800", notyet: "text-amber-800", neutral: "text-blue-800" }[tone];
  return (
    <div className={`px-5 py-4 text-[17px] leading-relaxed ${bg}`} role="status">
      {title && <p className={`mb-1 font-bold ${head}`}>{title}</p>}
      {children}
    </div>
  );
}

/** The one main action of a student screen: wide, at the bottom, easy to reach. */
export function MainButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button className={`${mainButtonClass} ${className}`} {...props} />
  );
}

/** MainButton look, for a link. */
export const mainButtonClass =
  "flex h-14 w-full items-center justify-center bg-blue-700 px-6 text-lg font-bold text-white shadow-[0_3px_0_var(--color-blue-900)] transition-colors hover:bg-blue-800 active:translate-y-[2px] active:shadow-none disabled:opacity-45 disabled:shadow-none";

export function SecondaryButton({ className = "", ...props }: ComponentProps<"button">) {
  return (
    <button
      className={`h-14 border-2 border-ink bg-white px-5 text-lg font-semibold text-ink transition-colors hover:bg-wash disabled:opacity-40 ${className}`}
      {...props}
    />
  );
}

/**
 * Ink bar at the top of a student screen: class name on the left, short
 * progress text on the right. Full width even inside the narrow column.
 */
export function StudentBar({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="-mt-6 mb-6 mx-[calc(50%-50vw)] bg-ink text-white">
      <div className="mx-auto flex max-w-xl items-center justify-between gap-4 px-5 py-2.5 text-[15px]">
        <span className="min-w-0 truncate font-semibold">{title}</span>
        {right && <span className="shrink-0 text-white/85 tabular-nums">{right}</span>}
      </div>
    </div>
  );
}

/** Page frame: a narrow column; the main action sits at the bottom of the screen. */
export function StudentFrame({ lang, dir, bar, children }: { lang: string; dir?: "rtl"; bar?: { title: string; right?: React.ReactNode }; children: React.ReactNode }) {
  return (
    <div className="overflow-x-clip">
      <main lang={lang} dir={dir} className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 pt-6 pb-8 text-[17px]">
        {bar && <StudentBar title={bar.title} right={bar.right} />}
        {children}
      </main>
    </div>
  );
}

/** Drop a heading the feedback text already starts with (« Pas tout à fait. Pas tout à fait. … »). */
export function withoutLead(text: string, lead: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[.!?\s]+$/u, "").trim();
  const t = text.trim();
  if (norm(t).startsWith(norm(lead))) return t.slice(lead.replace(/[.!?\s]+$/u, "").length).replace(/^[\s.!?,:;—–-]+/u, "");
  return t;
}

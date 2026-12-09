import Link from "next/link";
import { DELETE_WORDS, teacherDict, teacherLang } from "@/lib/i18n/teacher";
import type { ComponentProps } from "react";

const inputClass =
  "rounded-sm border-2 border-neutral-300 bg-white px-3 py-2 text-base font-normal outline-none focus:border-blue-700";

export function Field({
  label,
  hint,
  ...props
}: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
      {label}
      <input className={inputClass} {...props} />
      {hint && <span className="text-xs font-normal text-neutral-500">{hint}</span>}
    </label>
  );
}

export function TextArea({
  label,
  hint,
  ...props
}: ComponentProps<"textarea"> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
      {label}
      <textarea className={`${inputClass} text-sm`} {...props} />
      {hint && <span className="text-xs font-normal text-neutral-500">{hint}</span>}
    </label>
  );
}

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "danger" | "link" }) {
  return <button className={`${buttonClass(variant)} ${className}`} {...props} />;
}

/** Button look for a <Link> or <a> (same shapes as Button). */
export function buttonClass(variant: "primary" | "secondary" | "danger" | "link" = "primary") {
  const styles = {
    primary:
      "inline-flex items-center justify-center bg-blue-700 px-5 py-2.5 font-bold text-white shadow-[0_3px_0_var(--color-blue-900)] hover:bg-blue-800 active:translate-y-[2px] active:shadow-none",
    secondary: "inline-flex items-center justify-center border-2 border-ink bg-white px-4 py-2 font-semibold text-ink hover:bg-wash",
    danger:
      "inline-flex items-center justify-center bg-red-700 px-5 py-2.5 font-bold text-white shadow-[0_3px_0_var(--color-red-900)] hover:bg-red-800 active:translate-y-[2px] active:shadow-none",
    link: "text-sm text-blue-700 underline underline-offset-2 hover:text-blue-900",
  }[variant];
  return `${styles} transition-colors disabled:opacity-50 disabled:shadow-none disabled:translate-y-0`;
}

/** A tinted block with a bold first word or line. No side border. */
export function Notice({ tone, children }: { tone: "error" | "info" | "success"; children: React.ReactNode }) {
  const styles = {
    error: "bg-red-50 text-red-900",
    info: "bg-blue-50 text-ink",
    success: "bg-green-50 text-green-900",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`px-4 py-3 text-sm [&>strong:first-child]:font-bold ${styles}`}>
      {children}
    </p>
  );
}

/**
 * A page section: a 3 px ink rule on top, then the title and an optional aside
 * (a count, meta text, a link). No background, no padding: whitespace and the
 * rule do the separating.
 */
export function Section({
  title,
  aside,
  children,
  className = "",
  id,
}: {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`border-t-[3px] border-ink pt-3 ${className}`}>
      {(title || aside) && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          {title && <h2 className="text-xl font-bold">{title}</h2>}
          {aside && <div className="text-sm text-neutral-600">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** @deprecated Use Section. Kept while the pages move over; removed at the end of the redesign. */
export function Card({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Section title={title} aside={action}>
      {children}
    </Section>
  );
}

export type TagTone = "green" | "amber" | "red" | "blue" | "neutral";

/** Status word with a small square in its colour (« ■ Fragile »). Replaces pill badges. */
export function Tag({ tone, children, className = "" }: { tone: TagTone; children: React.ReactNode; className?: string }) {
  const square = { green: "bg-green-700", amber: "bg-amber-600", red: "bg-red-700", blue: "bg-blue-700", neutral: "bg-neutral-400" }[tone];
  const text = { green: "text-green-800", amber: "text-amber-800", red: "text-red-800", blue: "text-blue-800", neutral: "text-neutral-600" }[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${text} ${className}`}>
      <span aria-hidden className={`h-2.5 w-2.5 shrink-0 ${square}`} />
      {children}
    </span>
  );
}

/** Page metadata in a row: label above, value below (student count, last quiz, class code). */
export function KeyValues({ items }: { items: { label: string; value: React.ReactNode; mono?: boolean }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-3">
      {items.map((it) => (
        <div key={it.label}>
          <dt className="text-[13px] text-neutral-500">{it.label}</dt>
          <dd className={`font-semibold ${it.mono ? "font-mono tracking-widest" : ""}`}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Breadcrumb({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav className="mb-3 text-sm text-neutral-600 print:hidden">
      {items.map((item, i) => (
        <span key={i}>
          {i > 0 && (
            <span aria-hidden className="px-2 text-neutral-500">
              ›
            </span>
          )}
          {item.href ? (
            <Link href={item.href} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
              {item.label}
            </Link>
          ) : (
            item.label
          )}
        </span>
      ))}
    </nav>
  );
}

/** Two-step delete: the teacher types the delete word (SUPPRIMER, DELETE…). No browser dialog. */
export function DangerZone({
  label,
  description,
  action,
  lang,
  bare = false,
}: {
  label: string;
  description: string;
  action: (formData: FormData) => void | Promise<void>;
  lang: string;
  /** Inside a ruled list: vertical padding of a list row. */
  bare?: boolean;
}) {
  const t = teacherDict(lang);
  const word = DELETE_WORDS[teacherLang(lang)];
  return (
    <details className={`${bare ? "py-3" : ""} print:hidden`}>
      <summary className="cursor-pointer text-sm font-medium text-red-700 underline underline-offset-2">{label}</summary>
      <form action={action} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field
            label={t.common.typeToConfirm(description, word)}
            name="confirm"
            autoComplete="off"
            pattern={word}
            required
          />
        </div>
        <Button variant="danger" type="submit">
          {t.common.delete}
        </Button>
      </form>
    </details>
  );
}

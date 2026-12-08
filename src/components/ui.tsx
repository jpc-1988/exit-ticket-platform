import Link from "next/link";
import { DELETE_WORDS, teacherDict, teacherLang } from "@/lib/i18n/teacher";
import type { ComponentProps } from "react";

const inputClass =
  "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base font-normal outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15";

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
  const styles = {
    primary: "rounded-xl bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800",
    secondary: "rounded-xl border border-neutral-300 bg-white px-4 py-2 font-medium text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50",
    danger: "rounded-xl bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800",
    link: "text-sm text-blue-800 underline underline-offset-2 hover:text-blue-950",
  }[variant];
  return <button className={`${styles} transition disabled:opacity-50 ${className}`} {...props} />;
}

export function Notice({ tone, children }: { tone: "error" | "info" | "success"; children: React.ReactNode }) {
  const styles = {
    error: "border-red-700 bg-red-50 text-red-900",
    info: "border-blue-700 bg-white text-neutral-800",
    success: "border-green-700 bg-green-50 text-green-900",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-r-xl border-l-4 px-4 py-2.5 text-sm ${styles}`}>
      {children}
    </p>
  );
}

export function Card({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-5 sm:p-6 print:rounded-none print:border print:border-neutral-200">
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Breadcrumb({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav className="mb-2 text-sm text-neutral-500 print:hidden">
      {items.map((item, i) => (
        <span key={i}>
          {i > 0 && <span className="px-1.5 text-neutral-400">/</span>}
          {item.href ? (
            <Link href={item.href} className="hover:text-neutral-900 hover:underline">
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
  /** Inside a grouped panel: no panel of its own. */
  bare?: boolean;
}) {
  const t = teacherDict(lang);
  const word = DELETE_WORDS[teacherLang(lang)];
  return (
    <details className={`${bare ? "py-4" : "rounded-2xl bg-white p-5"} print:hidden`}>
      <summary className="cursor-pointer text-sm font-medium text-red-800">{label}</summary>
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

import Link from "next/link";
import type { ComponentProps } from "react";

const inputClass =
  "rounded-md border border-neutral-300 bg-white px-3 py-2 text-base font-normal outline-none focus:border-neutral-900 focus:ring-2 focus:ring-neutral-900/10";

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
      <textarea className={`${inputClass} font-mono text-sm`} {...props} />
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
    primary: "rounded-md bg-neutral-900 px-4 py-2 font-medium text-white hover:bg-neutral-700",
    secondary: "rounded-md border border-neutral-300 bg-white px-4 py-2 font-medium hover:bg-neutral-50",
    danger: "rounded-md bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-800",
    link: "text-sm text-neutral-600 underline hover:text-neutral-900",
  }[variant];
  return <button className={`${styles} transition disabled:opacity-50 ${className}`} {...props} />;
}

export function Notice({ tone, children }: { tone: "error" | "info" | "success"; children: React.ReactNode }) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    info: "border-neutral-200 bg-neutral-50 text-neutral-800",
    success: "border-green-200 bg-green-50 text-green-800",
  }[tone];
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-sm ${styles}`}>
      {children}
    </p>
  );
}

export function Card({ title, action, children }: { title?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-5">
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="font-semibold">{title}</h2>}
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
          {i > 0 && " / "}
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

/** Two-step delete: the teacher types SUPPRIMER. No browser dialog. */
export function DangerZone({
  label,
  description,
  action,
}: {
  label: string;
  description: string;
  action: (formData: FormData) => void | Promise<void>;
}) {
  return (
    <details className="rounded-lg border border-red-200 bg-white p-5 print:hidden">
      <summary className="cursor-pointer text-sm font-medium text-red-800">{label}</summary>
      <form action={action} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field
            label={`${description} Tapez SUPPRIMER pour confirmer.`}
            name="confirm"
            autoComplete="off"
            pattern="SUPPRIMER"
            required
          />
        </div>
        <Button variant="danger" type="submit">
          Supprimer
        </Button>
      </form>
    </details>
  );
}

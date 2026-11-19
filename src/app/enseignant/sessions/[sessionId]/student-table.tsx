"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { TONE_CLASS, type PracticeStatus } from "@/lib/exercises/status";
import { setTier } from "./actions";

type Tier = "passed" | "fragile" | "not_understood";

export type StudentRow = {
  id: string;
  name: string;
  correct: number;
  total: number;
  pct: number;
  tier: Tier;
  computed: Tier;
  /** Errors, most frequent first: a few words for the table, the full sentence on hover. */
  errors: { short: string; label: string }[];
  practice: PracticeStatus | null;
};

const TIER = {
  passed: { label: "Acquis", className: "bg-green-50 text-green-800" },
  fragile: { label: "Fragile", className: "bg-amber-50 text-amber-800" },
  not_understood: { label: "Non acquis", className: "bg-red-50 text-red-800" },
} as const;

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));

/** One row per student: whole-quiz score, level (editable), main error. */
export function StudentTable({ sessionId, rows }: { sessionId: string; rows: StudentRow[] }) {
  const [order, setOrder] = useState<"need" | "name">("need");
  const sorted = [...rows].sort((a, b) =>
    order === "name" ? a.name.localeCompare(b.name, "fr") : a.pct - b.pct || a.name.localeCompare(b.name, "fr"),
  );
  return (
    <div>
      <div className="mb-3 flex gap-3 text-xs text-neutral-600">
        <span>Trier :</span>
        {(
          [
            ["need", "à voir en premier"],
            ["name", "par nom"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setOrder(k)} className={order === k ? "font-medium text-neutral-900 underline" : "hover:underline"}>
            {label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-left text-neutral-500">
              <th className="py-2 pr-4 font-medium">Élève</th>
              <th className="py-2 pr-4 font-medium">Score</th>
              <th className="py-2 pr-4 font-medium">Niveau</th>
              <th className="py-2 pr-4 font-medium">Exercice</th>
              <th className="py-2 font-medium">Erreur principale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {sorted.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Link href={`/enseignant/sessions/${sessionId}/eleves/${r.id}`} className="underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap text-neutral-700">
                  {fmt(r.correct)}/{r.total} <span className="text-neutral-400">· {Math.round(r.pct)} %</span>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  <TierPill sessionId={sessionId} studentId={r.id} value={r.tier} computed={r.computed} />
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  {r.practice ? (
                    <span className={`rounded px-2 py-0.5 text-xs ${TONE_CLASS[r.practice.tone]}`}>{r.practice.label}</span>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                <td className="py-2 text-neutral-700" title={r.errors.map((e) => `• ${e.label}`).join("\n")}>
                  {r.errors[0]?.short ?? <span className="text-neutral-400">—</span>}
                  {r.errors.length > 1 && (
                    <span className="ml-1 text-xs text-neutral-400">
                      + {r.errors.slice(1).map((e) => e.short).join(" · ")}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-neutral-500">
        Niveau calculé sur l&apos;ensemble du quiz, visible par vous seul. Cliquez sur un niveau pour le changer : les exercices de
        l&apos;élève suivent (un exercice déjà commencé n&apos;est pas retiré). Cliquez sur un nom pour voir toutes ses réponses.
      </p>
    </div>
  );
}

function TierPill({ sessionId, studentId, value, computed }: { sessionId: string; studentId: string; value: Tier; computed: Tier }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const cls = `rounded px-2 py-0.5 text-xs ${TIER[value].className}`;
  if (editing) {
    return (
      <select
        autoFocus
        value={value}
        disabled={busy}
        aria-label="Niveau"
        className={cls}
        onBlur={() => !busy && setEditing(false)}
        onChange={async (e) => {
          setBusy(true);
          await setTier(sessionId, studentId, e.target.value as Tier).catch(() => null);
          setBusy(false);
          setEditing(false);
          router.refresh();
        }}
      >
        {(Object.keys(TIER) as Tier[]).map((t) => (
          <option key={t} value={t}>
            {TIER[t].label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <button type="button" className={`${cls} hover:ring-1 hover:ring-current`} onClick={() => setEditing(true)} title="Changer le niveau">
      {TIER[value].label}
      {value !== computed && <span className="ml-1 opacity-70">· modifié</span>}
    </button>
  );
}

"use client";

import { TAG_CLASS, TAG_TONE } from "@/components/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { TONE_CLASS, type PracticeStatus } from "@/lib/exercises/status";
import { localeOf, teacherDict, type TeacherDict } from "@/lib/i18n/teacher";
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
  passed: TAG_TONE.green,
  fragile: TAG_TONE.amber,
  not_understood: TAG_TONE.red,
} as const;

const fmt = (n: number, lang: string) => (Number.isInteger(n) ? String(n) : n.toLocaleString(localeOf(lang), { maximumFractionDigits: 1 }));

/** One row per student: whole-quiz score, level (editable), main error. */
export function StudentTable({ sessionId, rows, lang }: { sessionId: string; rows: StudentRow[]; lang: string }) {
  const all = teacherDict(lang);
  const t = all.studentTable;
  const [order, setOrder] = useState<"need" | "name">("need");
  const sorted = [...rows].sort((a, b) =>
    order === "name" ? a.name.localeCompare(b.name, lang) : a.pct - b.pct || a.name.localeCompare(b.name, lang),
  );
  return (
    <div>
      <div className="mb-3 flex gap-3 text-xs text-neutral-600">
        <span>{t.sort}</span>
        {(
          [
            ["need", t.byNeed],
            ["name", t.byName],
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
            <tr className="border-b-2 border-neutral-300 text-left text-[13px] tracking-wide text-neutral-500 uppercase">
              <th className="py-2 pr-4 font-semibold">{t.student}</th>
              <th className="py-2 pr-4 font-semibold">{all.history.score}</th>
              <th className="py-2 pr-4 font-semibold">{all.history.level}</th>
              <th className="py-2 pr-4 font-semibold">{all.history.practice}</th>
              <th className="py-2 font-semibold">{t.mainError}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {sorted.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Link href={`/enseignant/sessions/${sessionId}/eleves/${r.id}`} className="underline-offset-2 hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap text-neutral-700">
                  {fmt(r.correct, lang)}/{r.total} <span className="text-neutral-400">({Math.round(r.pct)} %)</span>
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  <TierPill sessionId={sessionId} studentId={r.id} value={r.tier} computed={r.computed} t={all} />
                </td>
                <td className="py-2 pr-4 whitespace-nowrap">
                  {r.practice ? (
                    <span className={`${TAG_CLASS} ${TONE_CLASS[r.practice.tone]}`}>{r.practice.label}</span>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                <td className="py-2 text-neutral-700" title={r.errors.map((e) => `• ${e.label}`).join("\n")}>
                  {r.errors[0]?.short ?? <span className="text-neutral-400">—</span>}
                  {r.errors.length > 1 && (
                    <span className="ml-1 text-xs text-neutral-400">
                      + {r.errors.slice(1).map((e) => e.short).join(", ")}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-neutral-500">
        {t.hint}
      </p>
    </div>
  );
}

function TierPill({ sessionId, studentId, value, computed, t }: { sessionId: string; studentId: string; value: Tier; computed: Tier; t: TeacherDict }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const cls = `${TAG_CLASS} ${TIER[value]}`;
  if (editing) {
    return (
      <select
        autoFocus
        value={value}
        disabled={busy}
        aria-label={t.history.level}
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
        {(Object.keys(TIER) as Tier[]).map((k) => (
          <option key={k} value={k}>
            {t.tiers[k]}
          </option>
        ))}
      </select>
    );
  }
  return (
    <button type="button" className={`${cls} hover:ring-1 hover:ring-current`} onClick={() => setEditing(true)} title={t.studentTable.changeLevel}>
      {t.tiers[value]}
      {value !== computed && <span className="ml-1 opacity-70">{t.studentTable.changed}</span>}
    </button>
  );
}

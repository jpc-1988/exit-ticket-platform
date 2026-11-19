import type { Enums, Json, Tables } from "@/lib/supabase/database.types";
import { Card } from "@/components/ui";
import { TierSelect } from "./exercises-panel";
import { RerunScoringButton } from "./rerun-button";

type Objective = { key: string; label: string };
type Misconception = { option: number; misconception: string };
type Tier = Enums<"tier">;

const TIER = {
  passed: { label: "Acquis", className: "bg-green-50 text-green-800" },
  fragile: { label: "Fragile", className: "bg-amber-50 text-amber-800" },
  not_understood: { label: "Non acquis", className: "bg-red-50 text-red-800" },
} as const;

export function Results({
  sessionId,
  objectives,
  items,
  scores,
  responses,
  students,
  absentIds,
  participantIds,
  error,
  scoringCost,
}: {
  sessionId: string;
  objectives: Objective[];
  items: Tables<"items">[];
  scores: Tables<"objective_scores">[];
  responses: { item_id: string; student_id: string; answer: Json; score: number | null }[];
  students: { id: string; first_name: string; last_initial: string }[];
  absentIds: string[];
  participantIds: string[];
  error: string | null;
  scoringCost?: number;
}) {
  const name = (id: string) => {
    const s = students.find((x) => x.id === id);
    return s ? `${s.first_name}${s.last_initial ? ` ${s.last_initial}.` : ""}` : "?";
  };
  const tierOf = (sc: Tables<"objective_scores">): Tier => sc.tier_override ?? sc.tier;
  const notJoined = students.filter((s) => !participantIds.includes(s.id) && !absentIds.includes(s.id));
  const scoredObjectives = objectives.filter((o) => scores.some((s) => s.objective_key === o.key));

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <Card>
          <p className="mb-3 text-sm text-red-800">La correction a échoué : {error}</p>
          <RerunScoringButton sessionId={sessionId} />
        </Card>
      )}

      <Card title="Résultats par objectif">
        <p className="mb-4 text-sm text-neutral-600">
          {participantIds.length} élève{participantIds.length > 1 ? "s" : ""} ont répondu
          {absentIds.length > 0 && ` · ${absentIds.length} absent${absentIds.length > 1 ? "s" : ""}`}
          {notJoined.length > 0 && ` · pas de réponse : ${notJoined.map((s) => s.first_name).join(", ")}`}
          {scoringCost !== undefined && ` · correction ≈ ${scoringCost.toFixed(3)} $`}
        </p>
        <div className="flex flex-col gap-5">
          {scoredObjectives.map((o) => {
            const rows = scores.filter((s) => s.objective_key === o.key);
            const avg = rows.reduce((sum, r) => sum + Number(r.score_pct), 0) / rows.length;
            const count = (t: Tier) => rows.filter((r) => tierOf(r) === t).length;
            const groups = new Map<string, number>();
            for (const r of rows.filter((r) => tierOf(r) !== "passed" && r.misconception_group)) {
              groups.set(r.misconception_group!, (groups.get(r.misconception_group!) ?? 0) + 1);
            }
            return (
              <div key={o.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">
                    <span className="mr-2 font-mono text-xs text-neutral-400">{o.key}</span>
                    {o.label}
                  </p>
                  <p className="text-sm text-neutral-600">moyenne {Math.round(avg)} %</p>
                </div>
                <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-neutral-100">
                  {(["passed", "fragile", "not_understood"] as const).map((t) => (
                    <div
                      key={t}
                      className={t === "passed" ? "bg-green-600" : t === "fragile" ? "bg-amber-500" : "bg-red-600"}
                      style={{ width: `${(count(t) / rows.length) * 100}%` }}
                      title={`${TIER[t].label} : ${count(t)}`}
                    />
                  ))}
                </div>
                <p className="mt-1 text-xs text-neutral-600">
                  {count("passed")} acquis · {count("fragile")} fragile{count("fragile") > 1 ? "s" : ""} · {count("not_understood")} non acquis
                </p>
                {groups.size > 0 && (
                  <ul className="mt-2 flex flex-col gap-1 text-sm text-neutral-700">
                    {[...groups.entries()]
                      .sort((a, b) => b[1] - a[1])
                      .map(([g, n]) => (
                        <li key={g}>
                          <span className="font-medium">{n} élève{n > 1 ? "s" : ""}</span> :{" "}
                          {g === "général" ? "difficultés sans erreur type dominante" : g}
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="Par question">
        <ol className="flex flex-col gap-3 text-sm">
          {items.map((it) => {
            const rs = responses.filter((r) => r.item_id === it.id && participantIds.includes(r.student_id));
            const rate = participantIds.length
              ? participantIds.reduce((sum, sid) => sum + Number(rs.find((r) => r.student_id === sid)?.score ?? 0), 0) / participantIds.length
              : 0;
            const options = (it.options as string[] | null) ?? [];
            const wrong = new Map<number, number>();
            for (const r of rs) {
              const c = (r.answer as { choice?: number }).choice;
              if (c !== undefined && c !== it.correct_option) wrong.set(c, (wrong.get(c) ?? 0) + 1);
            }
            const top = [...wrong.entries()].sort((a, b) => b[1] - a[1])[0];
            const topMisconception = top
              ? ((it.misconceptions as Misconception[] | null) ?? []).find((m) => m.option === top[0])?.misconception
              : undefined;
            return (
              <li key={it.id} className={`rounded-md border p-3 ${it.excluded ? "border-amber-200 bg-amber-50/50" : "border-neutral-200"}`}>
                <div className="flex items-start justify-between gap-4">
                  <p className={it.excluded ? "text-neutral-500" : ""}>
                    <span className="font-medium">Q{it.position}.</span> {it.prompt}
                    {it.is_spaced_review && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-800">Révision</span>}
                  </p>
                  <span className={`shrink-0 font-medium ${rate >= 0.8 ? "text-green-700" : rate >= 0.5 ? "text-amber-700" : "text-red-700"}`}>
                    {Math.round(rate * 100)} %
                  </span>
                </div>
                {top && (
                  <p className="mt-1 text-neutral-600">
                    Erreur la plus fréquente ({top[1]} élève{top[1] > 1 ? "s" : ""}) : « {options[top[0]]} »
                    {topMisconception && <span className="block text-xs text-neutral-500">→ {topMisconception}</span>}
                  </p>
                )}
                {it.excluded && <p className="mt-1 text-xs text-amber-800">Retirée du calcul : {it.exclusion_reason}</p>}
              </li>
            );
          })}
        </ol>
      </Card>

      <Card title="Par élève">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-neutral-500">
                <th className="py-2 pr-4 font-medium">Élève</th>
                {scoredObjectives.map((o) => (
                  <th key={o.key} className="py-2 pr-4 font-mono font-medium" title={o.label}>
                    {o.key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {participantIds
                .map((id) => ({ id, name: name(id) }))
                .sort((a, b) => a.name.localeCompare(b.name, "fr"))
                .map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4">{s.name}</td>
                    {scoredObjectives.map((o) => {
                      const sc = scores.find((x) => x.student_id === s.id && x.objective_key === o.key);
                      if (!sc) return <td key={o.key} className="py-2 pr-4 text-neutral-400">—</td>;
                      return (
                        <td key={o.key} className="py-2 pr-4" title={sc.misconception_group ?? ""}>
                          <TierSelect
                            sessionId={sessionId}
                            studentId={s.id}
                            objectiveKey={o.key}
                            value={tierOf(sc)}
                            computed={sc.tier}
                            score={Number(sc.score_pct)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-neutral-500">
          Ces niveaux ne sont visibles que par vous. Changer le niveau d&apos;un élève met à jour ses exercices (un
          exercice déjà commencé n&apos;est pas retiré).
        </p>
      </Card>
    </div>
  );
}

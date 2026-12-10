import { Section } from "@/components/ui";
import { ErrorGrid } from "@/components/error-grid";
import { buildErrorGrid } from "@/lib/error-grid";
import { errorIndex } from "@/lib/errors";
import type { PracticeStatus } from "@/lib/exercises/status";
import type { Enums, Json, Tables } from "@/lib/supabase/database.types";
import { localeOf, teacherDict, type TeacherDict } from "@/lib/i18n/teacher";
import { FeedbackControl } from "@/components/feedback-control";
import { feedbackKey, type CurrentFeedback } from "@/lib/feedback";
import { RemoveFromScore } from "./remove-from-score";
import { RerunScoringButton } from "./rerun-button";
import { ShortGrades } from "./short-grades";
import { StudentTable, type StudentRow } from "./student-table";

type Objective = { key: string; label: string };
export type ReviewLine = { position: number; prompt: string; label: string; short: string; from: string; had: number; fixed: number; still: string[]; classRate: number };
type Tier = Enums<"tier">;

const TIER_BAR = { passed: "bg-green-600", fragile: "bg-amber-500", not_understood: "bg-red-600" } as const;

export function Results({
  sessionId,
  objectives,
  errorsCatalogue,
  items,
  results,
  legacyScored,
  objectiveScores,
  responses,
  students,
  absentIds,
  participantIds,
  error,
  practice,
  review,
  feedback,
  scoredAt,
  lang,
}: {
  /** When levels were last computed (finalizeSession), to spot grades checked since. */
  scoredAt: string | null;
  lang: string;
  /** The teacher's verdicts on this quiz's AI output, by feedbackKey. */
  feedback: Record<string, CurrentFeedback>;
  sessionId: string;
  objectives: Objective[];
  errorsCatalogue: Json;
  items: Tables<"items">[];
  results: Tables<"quiz_results">[];
  /** Closed before levels were computed on the whole quiz. */
  legacyScored: boolean;
  objectiveScores: Tables<"objective_scores">[];
  responses: { item_id: string; student_id: string; answer: Json; score: number | null; error_key: string | null; graded_by: string | null; model_score: number | null; updated_at: string }[];
  students: { id: string; first_name: string; last_initial: string }[];
  absentIds: string[];
  participantIds: string[];
  error: string | null;
  /** Each student's practice status for this quiz. */
  practice: Record<string, PracticeStatus>;
  /** Targeted review questions and what they showed. */
  review: ReviewLine[];
}) {
  const all = teacherDict(lang);
  const t = all.results;
  const name = (id: string) => {
    const s = students.find((x) => x.id === id);
    return s ? `${s.first_name}${s.last_initial ? ` ${s.last_initial}.` : ""}` : "?";
  };
  const idx = errorIndex(errorsCatalogue, items);
  const tierOf = (r: Tables<"quiz_results">): Tier => r.tier_override ?? r.tier;
  const notJoined = students.filter((s) => !participantIds.includes(s.id) && !absentIds.includes(s.id));
  const objectiveLabel = (key?: string) => objectives.find((o) => o.key === key)?.label;

  if (error || (legacyScored && !results.length)) {
    return (
      <Section>
        {error ? (
          <p className="mb-3 text-sm text-red-800">{t.gradingFailed(error)}</p>
        ) : (
          <p className="mb-3 text-sm text-neutral-700">{t.legacy}</p>
        )}
        <RerunScoringButton sessionId={sessionId} label={error ? t.rerun : t.recompute} lang={lang} />
      </Section>
    );
  }

  // ---- class: levels and errors
  const count = (tier: Tier) => results.filter((r) => tierOf(r) === tier).length;
  const avg = results.length ? results.reduce((s, r) => s + Number(r.score_pct), 0) / results.length : 0;
  const errorCounts = new Map<string, number>();
  for (const r of results) {
    for (const k of r.errors) errorCounts.set(k, (errorCounts.get(k) ?? 0) + 1);
  }
  const unexplained = results.filter((r) => tierOf(r) !== "passed" && !r.errors.length).length;

  const rows: StudentRow[] = results.map((r) => ({
    id: r.student_id,
    name: name(r.student_id),
    correct: Number(r.correct),
    total: r.total,
    pct: Number(r.score_pct),
    tier: tierOf(r),
    computed: r.tier,
    errors: r.errors.map((k) => ({ short: idx.short(k), label: idx.label(k) })),
    practice: practice[r.student_id] ?? null,
  }));

  const grid = buildErrorGrid({
    students: students.map((s) => ({ id: s.id, name: name(s.id) })),
    results: results.map((r) => ({ ...r, score_pct: Number(r.score_pct) })),
    short: idx.short,
    label: idx.label,
    locale: localeOf(lang),
  });

  // Grades the teacher checked after levels were computed: levels are stale until « Recalculer ».
  const regraded = scoredAt ? responses.filter((r) => r.graded_by === "teacher" && r.updated_at > scoredAt).length : 0;

  return (
    <div className="flex flex-col gap-10">
      {regraded > 0 && (
        <Section>
          <p className="mb-3 text-sm text-neutral-700">{t.gradesChanged(regraded)}</p>
          <RerunScoringButton sessionId={sessionId} label={t.recompute} lang={lang} />
        </Section>
      )}
      <Section title={all.grid.title} aside={<span className="font-bold text-ink">{all.grid.present(grid.present, grid.enrolled)}</span>}>
        <ErrorGrid grid={grid} sessionId={sessionId} caption={all.grid.title} t={all} practice={practice} />
      </Section>
      <Section title={t.classResults}>
        <p className="text-sm text-neutral-600">
          {t.classLine(participantIds.length, absentIds.length, notJoined.map((s) => s.first_name), results.length ? Math.round(avg) : null)}
        </p>

        {results.length > 0 && (
          <>
            <div className="mt-3 flex h-3 overflow-hidden bg-neutral-100">
              {(["passed", "fragile", "not_understood"] as const).map((tier) => (
                <div key={tier} className={TIER_BAR[tier]} style={{ width: `${(count(tier) / results.length) * 100}%` }} title={`${count(tier)} ${all.tiers[tier]}`} />
              ))}
            </div>
            <p className="mt-1 text-xs text-neutral-600">
              {t.tierLine(count("passed"), count("fragile"), count("not_understood"))}
            </p>
          </>
        )}

        {(errorCounts.size > 0 || unexplained > 0) && (
          <div className="mt-5">
            <h3 className="text-sm font-medium">{t.frequentErrors}</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm text-neutral-700">
              {[...errorCounts.entries()]
                .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                .map(([k, n]) => {
                  const obj = idx.objective(k);
                  const known = idx.catalogue.some((e) => e.key === k);
                  return (
                    <li key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <span>
                        <span className="font-medium">{all.common.students(n)}</span>{" "}
                        : {idx.label(k)}
                        {obj && (
                          <span className="ml-2 tabular-nums tracking-wide text-xs text-neutral-500" title={objectiveLabel(obj)}>
                            {obj}
                          </span>
                        )}
                      </span>
                      {known && <FeedbackControl sessionId={sessionId} kind="error_label" targetId={k} current={feedback[feedbackKey("error_label", k)]} lang={lang} />}
                    </li>
                  );
                })}
              {unexplained > 0 && (
                <li className="text-neutral-500">
                  {t.unexplained(unexplained)}
                </li>
              )}
            </ul>
          </div>
        )}

        <div className="mt-6">
          <h3 className="text-sm font-medium">{t.byObjective}</h3>
          <p className="mt-0.5 text-[13px] text-neutral-500">{t.byObjectiveHint}</p>
          <div className="mt-3 flex flex-col gap-4">
            {objectives.map((o) => {
              const rs = objectiveScores.filter((s) => s.objective_key === o.key);
              if (!rs.length) return null;
              const mean = rs.reduce((sum, r) => sum + Number(r.score_pct), 0) / rs.length;
              const n = items.filter((i) => i.objective_key === o.key && !i.excluded && !i.is_spaced_review).length;
              return (
                <div key={o.key}>
                  <p className="text-sm">
                    <span className="mr-2 tabular-nums tracking-wide text-xs text-neutral-500">{o.key}</span>
                    {o.label}
                  </p>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden bg-neutral-100">
                      <div className={mean >= 80 ? "h-full bg-green-600" : mean >= 50 ? "h-full bg-amber-500" : "h-full bg-red-600"} style={{ width: `${mean}%` }} />
                    </div>
                    <span className="w-44 shrink-0 text-xs text-neutral-600">
                      {t.objectiveMeta(Math.round(mean), n, rs.length)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Section>

      {review.length > 0 && (
        <Section title={all.quizForm.review}>
          <ul className="flex flex-col gap-3 text-sm">
            {review.map((r) => (
              <li key={r.position}>
                <p>
                  <span className="font-medium">{r.short}</span> <span className="text-neutral-500">{t.reviewFrom(r.from)}</span>
                </p>
                <p className="mt-0.5 text-neutral-700">
                  {r.had > 0 ? t.reviewFixed(r.fixed, r.had) : t.reviewNobody}
                  {r.still.length > 0 && <span className="text-red-800"> {t.reviewStill(r.still.join(", "))}</span>}
                  <span className="text-neutral-500"> {t.reviewClass(Math.round(r.classRate * 100), r.position)}</span>
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t.byStudent}>
        <StudentTable sessionId={sessionId} rows={rows} lang={lang} />
      </Section>

      <Section title={t.byQuestion}>
        <ol className="flex flex-col gap-3 text-sm">
          {items.map((it) => {
            const rs = responses.filter((r) => r.item_id === it.id && participantIds.includes(r.student_id));
            const rate = participantIds.length
              ? participantIds.reduce((sum, sid) => sum + Number(rs.find((r) => r.student_id === sid)?.score ?? 0), 0) / participantIds.length
              : 0;
            return (
              <li key={it.id} className={` border p-3 ${it.excluded ? "border-amber-200 bg-amber-50/50" : "border-neutral-200"}`}>
                <div className="flex items-start justify-between gap-4">
                  <p className={it.excluded ? "text-neutral-500" : ""}>
                    <span className="font-medium">Q{it.position}.</span> {it.prompt}
                    <span className="ml-2 tabular-nums tracking-wide text-xs text-neutral-500">{it.objective_key}</span>
                    {it.is_spaced_review && <span className="ml-2 bg-blue-50 px-1.5 py-0.5 text-xs text-blue-800">{all.editor.reviewBadge}</span>}
                  </p>
                  <span className={`shrink-0 font-medium ${rate >= 0.8 ? "text-green-700" : rate >= 0.5 ? "text-amber-700" : "text-red-700"}`}>
                    {Math.round(rate * 100)} %
                  </span>
                </div>
                {it.type === "mcq" ? <McqError item={it} responses={rs} idx={idx} t={all} /> : <ShortError responses={rs} idx={idx} t={all} />}
                {it.type === "short" && (
                  <ShortGrades
                    sessionId={sessionId}
                    itemId={it.id}
                    lang={lang}
                    lines={rs
                      // graded_by null: the grader returned nothing for it; the teacher grades it here.
                      .filter((r) => (r.graded_by === "model" || r.graded_by === "teacher" || r.graded_by === null) && ((r.answer as { text?: string }).text ?? "").trim())
                      .map((r) => ({
                        studentId: r.student_id,
                        name: name(r.student_id),
                        text: (r.answer as { text: string }).text,
                        score: r.score === null ? null : Number(r.score),
                        gradedBy: r.graded_by,
                        modelScore: r.model_score === null ? null : Number(r.model_score),
                      }))
                      .sort((a, b) => a.name.localeCompare(b.name))}
                  />
                )}
                {it.excluded && <p className="mt-1 text-xs text-amber-800">{t.excluded(it.exclusion_reason ?? "")}</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-2">
                  {it.teacher_written ? <span /> : <FeedbackControl sessionId={sessionId} kind="item" targetId={it.id} current={feedback[feedbackKey("item", it.id)]} lang={lang} />}
                  {!it.is_spaced_review && (!it.excluded || it.teacher_excluded) && (
                    <RemoveFromScore sessionId={sessionId} itemId={it.id} removed={it.teacher_excluded} lang={lang} />
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
    </div>
  );
}

type Resp = { answer: Json; score: number | null; error_key: string | null };

function McqError({ item, responses, idx, t }: { item: Tables<"items">; responses: Resp[]; idx: ReturnType<typeof errorIndex>; t: TeacherDict }) {
  const options = (item.options as string[] | null) ?? [];
  const wrong = new Map<number, number>();
  for (const r of responses) {
    const c = (r.answer as { choice?: number }).choice;
    if (c !== undefined && c !== item.correct_option) wrong.set(c, (wrong.get(c) ?? 0) + 1);
  }
  const top = [...wrong.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const key = idx.keyOf(item, top[0]);
  return (
    <p className="mt-1 text-neutral-600">
      {t.results.topError(top[1])} « {options[top[0]]} »
      {key && <span className="block text-[13px] text-neutral-500">→ {idx.label(key)}</span>}
    </p>
  );
}

/** Open question: a real wrong answer, quoted, from the most common error. */
function ShortError({ responses, idx, t }: { responses: Resp[]; idx: ReturnType<typeof errorIndex>; t: TeacherDict }) {
  const wrong = responses.filter((r) => Number(r.score ?? 0) < 1 && ((r.answer as { text?: string }).text ?? "").trim());
  if (!wrong.length) return null;
  const counts = new Map<string, number>();
  for (const r of wrong) if (r.error_key) counts.set(r.error_key, (counts.get(r.error_key) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const pool = top ? wrong.filter((r) => r.error_key === top[0]) : wrong;
  // The longest answer of the group usually shows the reasoning best.
  const sample = [...pool].sort((a, b) => ((b.answer as { text: string }).text.length - (a.answer as { text: string }).text.length))[0];
  return (
    <p className="mt-1 text-neutral-600">
      {top ? t.results.topError(top[1]) : t.results.typicalIncomplete(wrong.length)} «{" "}
      {(sample.answer as { text: string }).text.trim().slice(0, 240)} »
      {top && <span className="block text-[13px] text-neutral-500">→ {idx.label(top[0])}</span>}
    </p>
  );
}

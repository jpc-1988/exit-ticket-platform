import Link from "next/link";
import type { Grid, Tier } from "@/lib/error-grid";
import type { TeacherDict } from "@/lib/i18n/teacher";
import { TONE_CLASS, type PracticeStatus } from "@/lib/exercises/status";
import { Tag, TAG_CLASS, type TagTone } from "./ui";

const TIER_TONE: Record<Tier, TagTone> = { passed: "green", fragile: "amber", not_understood: "red" };

/**
 * Students × errors table of one closed quiz. A bar = the student made that
 * error; a dot = not made. Computed in code (`lib/error-grid.ts`).
 * The level is the quiz's; the practice column, when given, shows what came
 * after it (e.g. a passed re-check), so a « Non acquis » is never read alone.
 */
export function ErrorGrid({
  grid,
  sessionId,
  caption,
  t,
  practice,
}: {
  grid: Grid;
  sessionId: string;
  caption: string;
  t: TeacherDict;
  /** Each student's practice for this quiz (`practiceStatus`); omitted = no column. */
  practice?: Record<string, PracticeStatus>;
}) {
  const head = "py-2 pr-3 text-left align-bottom text-[13px] font-semibold tracking-wide text-neutral-500 uppercase";
  const others = grid.otherCount > 0;
  return (
    <div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[560px] text-[15px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b-2 border-neutral-300">
              <th scope="col" className={head}>
                {t.klass.colStudent}
              </th>
              <th scope="col" className={`${head} text-right`}>
                {t.history.score}
              </th>
              <th scope="col" className={head}>
                {t.history.level}
              </th>
              {practice && (
                <th scope="col" className={head}>
                  {t.history.practice}
                </th>
              )}
              {grid.columns.map((c) => (
                <th key={c.key} scope="col" title={c.label} className="w-[11%] min-w-[4.5rem] px-1.5 py-2 text-center align-bottom">
                  {/* Equal columns; a long label breaks inside words instead of running into its neighbour, and stops at 4 lines (full text in the title). */}
                  <span className="line-clamp-4 text-[12.5px] leading-tight font-semibold text-balance hyphens-auto text-ink [overflow-wrap:anywhere]">{c.short}</span>
                  <span className="mt-0.5 block text-[12px] font-normal text-neutral-500">{t.common.students(c.count)}</span>
                </th>
              ))}
              {others && (
                <th scope="col" className={`${head} text-center`}>
                  {t.grid.others}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((r) => (
              <tr key={r.id} className={`border-b border-neutral-200 ${r.absent ? "text-neutral-500" : ""}`}>
                <th scope="row" className="py-2 pr-3 text-left font-medium whitespace-nowrap">
                  <Link href={`/enseignant/sessions/${sessionId}/eleves/${r.id}`} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
                    {r.name}
                  </Link>
                </th>
                <td className="py-2 pr-3 text-right font-semibold whitespace-nowrap">{r.scorePct === null ? "—" : `${Math.round(r.scorePct)} %`}</td>
                <td className="py-2 pr-3 whitespace-nowrap">
                  {r.tier ? <Tag tone={TIER_TONE[r.tier]}>{t.tiers[r.tier]}</Tag> : <span className="text-sm">{t.grid.absent}</span>}
                </td>
                {practice && (
                  <td className="py-2 pr-3 whitespace-nowrap">
                    {practice[r.id] ? <span className={`${TAG_CLASS} ${TONE_CLASS[practice[r.id].tone]}`}>{practice[r.id].label}</span> : null}
                  </td>
                )}
                {grid.columns.map((c) => (
                  <td key={c.key} className="px-1.5 py-2 text-center">
                    {r.absent ? null : r.has.has(c.key) ? (
                      <>
                        <span aria-hidden className="inline-block h-4 w-10 bg-blue-700 align-middle" />
                        <span className="sr-only">{t.grid.made}</span>
                      </>
                    ) : (
                      <>
                        <span aria-hidden className="inline-block h-1.5 w-1.5 bg-neutral-300 align-middle" />
                        <span className="sr-only">{t.grid.notMade}</span>
                      </>
                    )}
                  </td>
                ))}
                {others && <td className="py-2 text-center font-semibold">{!r.absent && r.others > 0 ? r.others : ""}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {grid.columns.length === 0 && grid.present > 0 && <p className="mt-3 text-neutral-600">{t.grid.noErrors}</p>}
      <p className="mt-3 text-[13px] text-neutral-500">{t.grid.footnote}</p>
    </div>
  );
}

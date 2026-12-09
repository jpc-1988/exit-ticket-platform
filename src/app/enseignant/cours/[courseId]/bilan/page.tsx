import { Section, Notice } from "@/components/ui";
import { localeOf } from "@/lib/i18n/teacher";
import { impactReport, type Rate } from "@/lib/impact";
import { loadReportScope, ReportHeader } from "../report-header";

export const dynamic = "force-dynamic";

/**
 * What the platform does for the class, in plain counts: practice and its
 * re-checks, errors revisited later, quiz after quiz, participation and cost.
 * Printable for the school's leadership.
 */
export default async function ImpactPage({ params, searchParams }: { params: Promise<{ courseId: string }>; searchParams: Promise<{ classe?: string }> }) {
  const { courseId } = await params;
  const { classe } = await searchParams;
  const { supabase, t: all, lang, course, sections, chosen, sectionIds } = await loadReportScope(courseId, classe);
  const t = all.impact;
  const r = await impactReport(supabase, sectionIds, requestTime(), lang);
  const locale = localeOf(lang);
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" });
  const pctText = (x: number) => `${Math.round(x)}${lang === "en" ? "%" : "\u00a0%"}`;
  // A percentage on fewer than 10 cases says more than the data does.
  const rate = ({ n, of }: Rate) => (of ? t.rate(n, of, of >= 10 ? pctText((n / of) * 100) : null) : t.none);
  const money = (x: number | null) => (x === null ? t.none : x.toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: 2 }));
  const sectionName = (id: string) => sections.find((s) => s.id === id)?.name ?? "";
  const shown = sections.filter((s) => sectionIds.includes(s.id));
  const first = r.quizzes[0]?.date;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <ReportHeader
        course={course}
        sections={sections}
        chosen={chosen}
        page="bilan"
        title={t.title(course.name)}
        t={all}
        intro={first ? <p className="text-sm text-neutral-600">{t.period(r.quizzes.length, new Date(first).toLocaleDateString(locale, { dateStyle: "long", timeZone: "America/New_York" }))}</p> : undefined}
      />
      {!r.quizzes.length ? (
        <Notice tone="info">{t.empty}</Notice>
      ) : (
        <>
          <Notice tone="info">{t.caveat}</Notice>

          <Section title={t.practiceTitle}>
            <p className="text-sm text-neutral-600">{t.practiceIntro(r.practice.sent)}</p>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <Stat label={t.r1} value={rate(r.practice.r1)} />
              <Stat label={t.r2} value={rate(r.practice.r2)} />
              <Stat label={t.afterPractice} value={rate(r.practice.passedAfterPractice)} strong />
              <Stat label={t.failedTwice} value={String(r.practice.failedTwice)} />
            </dl>
          </Section>

          <Section title={t.reviewTitle}>
            {r.review.fixed + r.review.persistent === 0 ? (
              <p className="text-sm text-neutral-600">{t.reviewNone}</p>
            ) : (
              <>
                <p className="text-sm text-neutral-600">{t.reviewIntro}</p>
                <dl className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Stat label={t.fixed} value={rate({ n: r.review.fixed, of: r.review.fixed + r.review.persistent })} strong />
                  <Stat label={t.persistent} value={String(r.review.persistent)} />
                </dl>
                <table className="mt-5 w-full text-sm">
                  <caption className="mb-1 text-left font-medium">{t.reviewTop}</caption>
                  <thead className="border-b-2 border-neutral-300 text-left text-[13px] tracking-wide text-neutral-500 uppercase">
                    <tr>
                      <th className="py-1.5 font-semibold" />
                      <th className="py-1.5 text-right font-semibold">{t.fixed}</th>
                      <th className="py-1.5 text-right font-semibold">{t.persistent}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.review.top.map((e, i) => (
                      <tr key={i} className="border-t border-neutral-200">
                        <td className="py-1.5 pr-3">{e.short}</td>
                        <td className="py-1.5 text-right tabular-nums">{e.fixed}</td>
                        <td className="py-1.5 text-right tabular-nums">{e.persistent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </Section>

          <Section title={t.trendTitle}>
            <div className="flex flex-col gap-10">
              {shown.map((s) => {
                const rows = r.quizzes.filter((q) => q.section_id === s.id);
                if (!rows.length) return null;
                return (
                  <table key={s.id} className="w-full text-sm">
                    {shown.length > 1 && <caption className="mb-1 text-left font-medium">{sectionName(s.id)}</caption>}
                    <thead className="border-b-2 border-neutral-300 text-left text-[13px] tracking-wide text-neutral-500 uppercase">
                      <tr>
                        <th className="w-20 py-1.5 font-semibold">{t.date}</th>
                        <th className="py-1.5 font-semibold">{t.quiz}</th>
                        <th className="w-16 py-1.5 text-right font-semibold">{t.answered}</th>
                        <th className="w-40 py-1.5 pl-4 font-semibold sm:w-56">{t.average}</th>
                        <th className="w-20 py-1.5 text-right font-semibold">{t.notUnderstood}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((q) => (
                        <tr key={q.session_id} className="border-t border-neutral-200 align-middle">
                          <td className="py-2 whitespace-nowrap text-neutral-600">{day(q.date)}</td>
                          <td className="py-2 pr-3">
                            {q.title}
                            {q.archived && <span className="ml-2 text-[13px] text-neutral-500">{t.archived}</span>}
                          </td>
                          <td className="py-2 text-right tabular-nums">{q.expected !== null ? `${q.participants}/${q.expected}` : q.participants}</td>
                          <td className="py-2 pl-4">
                            {q.avg === null ? (
                              t.none
                            ) : (
                              <span className="flex items-center gap-2">
                                <span className="h-2 flex-1 bg-neutral-100" aria-hidden>
                                  <span className="block h-2 bg-blue-700/70" style={{ width: `${Math.max(2, Math.min(100, q.avg))}%` }} />
                                </span>
                                <span className="w-12 text-right tabular-nums">{pctText(q.avg)}</span>
                              </span>
                            )}
                          </td>
                          <td className="py-2 text-right tabular-nums">{q.notUnderstood === null ? t.none : pctText(q.notUnderstood)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })}
            </div>
          </Section>

          <Section title={t.participationTitle}>
            <dl className="grid gap-4 sm:grid-cols-3">
              <Stat label={t.quizAnswered} value={rate(r.participation.answered)} />
              <Stat label={t.mandatoryDone} value={rate(r.participation.mandatoryDone)} />
              <Stat label={t.onTime} value={rate(r.participation.onTime)} />
            </dl>
            <p className="mt-5 text-sm text-neutral-700">{t.costLine(money(r.cost.total), money(r.cost.perQuiz), money(r.cost.perAnswer))}</p>
          </Section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="border-t-2 border-neutral-300 pt-2">
      <dt className="text-sm text-neutral-600">{label}</dt>
      <dd className={`mt-0.5 text-2xl ${strong ? "font-extrabold" : "font-bold"}`}>{value}</dd>
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

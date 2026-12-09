import Link from "next/link";
import { Section, TAG_CLASS, TAG_TONE } from "@/components/ui";
import { localeOf } from "@/lib/i18n/teacher";
import { qualityAudit, type ItemFlag } from "@/lib/impact";
import { FEEDBACK_KINDS, summariseFeedback } from "@/lib/feedback";
import { loadReportScope, ReportHeader } from "../report-header";

export const dynamic = "force-dynamic";

/** Flags worth the teacher's time, most serious first. Excluded/unverified are already shown on the quiz page. */
const SERIOUS: ItemFlag[] = ["key", "hard", "easy", "excluded", "unverified"];

/** What students' answers say about the AI's questions and practice. Deterministic rules only. */
export default async function QualityPage({ params, searchParams }: { params: Promise<{ courseId: string }>; searchParams: Promise<{ classe?: string }> }) {
  const { courseId } = await params;
  const { classe } = await searchParams;
  const { supabase, t: all, lang, course, sections, chosen, sectionIds } = await loadReportScope(courseId, classe);
  const t = all.audit;
  const { quizzes, sets, grading } = await qualityAudit(supabase, sectionIds, lang);
  const locale = localeOf(lang);
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "America/New_York" });
  const pctText = (x: number) => `${Math.round(x * 100)}${lang === "en" ? "%" : " %"}`;
  const money = (x: number) => x.toLocaleString(locale, { style: "currency", currency: "USD", maximumFractionDigits: 2 });

  const items = quizzes.flatMap((q) => q.items.map((i) => ({ ...i, quiz: q })));
  const flagged = items
    .filter((i) => i.flags.length)
    .sort((a, b) => SERIOUS.indexOf(a.flags[0]) - SERIOUS.indexOf(b.flags[0]) || b.quiz.date.localeCompare(a.quiz.date));
  const flaggedSets = sets.filter((s) => s.flagged || s.signal);
  const sectionName = (id: string) => sections.find((s) => s.id === id)?.name ?? "";
  const multi = sectionIds.length > 1;
  const quizOf = new Map(quizzes.map((q) => [q.session_id, q]));
  const { data: feedbackRows } = quizzes.length
    ? await supabase
        .from("ai_feedback")
        .select("session_id, target_kind, target_id, verdict, reasons, comment, edit, snapshot, created_at")
        .in("session_id", quizzes.map((q) => q.session_id))
    : { data: [] };
  const fb = summariseFeedback(feedbackRows ?? []);
  const tf = all.feedback;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <ReportHeader course={course} sections={sections} chosen={chosen} page="qualite" title={t.title(course.name)} t={all} intro={<p className="text-sm text-neutral-600">{t.intro}</p>} />

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Tile label={t.questions} value={items.length} />
        <Tile label={t.toCheck} value={flagged.length} />
        <Tile label={t.keys} value={items.filter((i) => i.flags.includes("key")).length} alert />
        <Tile label={t.setsFlagged} value={flaggedSets.length} />
      </dl>

      <Section title={tf.title}>
        <p className="text-sm text-neutral-500">{tf.hint}</p>
        {fb.wrong.length || fb.editedItems || FEEDBACK_KINDS.some((k) => fb.byKind[k].good) ? (
          <div className="mt-3 flex flex-col gap-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
              {FEEDBACK_KINDS.map((k) => (
                <div key={k}>
                  <dt className="text-neutral-500">{tf.kinds[k]}</dt>
                  <dd className="tabular-nums">{tf.counts(fb.byKind[k].good, fb.byKind[k].wrong)}</dd>
                </div>
              ))}
            </dl>
            {fb.editedItems > 0 && (
              <p>
                {tf.edited(fb.editedItems)}
                <span className="block text-[13px] text-neutral-500">{tf.editKinds(fb.edits.manual, fb.edits.regenerated, fb.edits.request, fb.edits.deleted)}</span>
              </p>
            )}
            {fb.reasons.length > 0 && (
              <p>
                <span className="font-medium">{tf.reasonsTitle} </span>
                {fb.reasons.map((r) => `${tf.reasons[r.reason]} (${r.n})`).join(", ")}
              </p>
            )}
            {fb.wrong.length > 0 && (
              <div>
                <h3 className="font-medium">{tf.listTitle}</h3>
                <ul className="mt-1 flex flex-col divide-y divide-neutral-200">
                  {fb.wrong.map((w) => {
                    const q = quizOf.get(w.session_id);
                    const [first, ...rest] = w.snapshot.split("\n");
                    return (
                      <li key={`${w.session_id}:${w.target_kind}:${w.target_id}`} className="py-3">
                        <p className="text-neutral-500">
                          <Link href={`/enseignant/sessions/${w.session_id}`} className="underline-offset-2 hover:underline">
                            {q && multi && `${sectionName(q.section_id)}, `}
                            {q ? `${q.title}, ${day(q.date)}` : all.audit.open}
                          </Link>
                          {" · "}
                          {tf.kinds[w.target_kind as keyof typeof tf.kinds]}
                        </p>
                        <p className="mt-1 font-medium text-neutral-900">{first}</p>
                        {rest.length > 0 && <p className="mt-0.5 whitespace-pre-line text-xs text-neutral-600">{rest.join("\n")}</p>}
                        <ul className="mt-1.5 flex flex-wrap gap-1.5">
                          {w.reasons.map((r) => (
                            <li key={r} className={`${TAG_CLASS} ${TAG_TONE.amber}`}>
                              {tf.reasons[r as keyof typeof tf.reasons] ?? r}
                            </li>
                          ))}
                        </ul>
                        {w.comment && <p className="mt-1 italic text-neutral-700">{w.comment}</p>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-3 text-sm text-neutral-600">{tf.none}</p>
        )}
      </Section>

      <Section title={t.itemsTitle}>
        <p className="text-sm text-neutral-500">{t.itemsHint}</p>
        {flagged.length ? (
          <ul className="mt-3 flex flex-col divide-y divide-neutral-200">
            {flagged.map((i) => (
              <li key={i.item_id} className="py-3 text-sm">
                <p className="text-neutral-500">
                  <Link href={`/enseignant/sessions/${i.session_id}`} className="underline-offset-2 hover:underline">
                    {multi && `${sectionName(i.quiz.section_id)}, `}
                    {i.quiz.title}, {day(i.quiz.date)}
                  </Link>
                  {" · "}Q{i.position}
                  {i.pCorrect !== null && i.n > 0 && <span>{" · "}{t.success(pctText(i.pCorrect), i.n)}</span>}
                </p>
                <p className="mt-1 font-medium text-neutral-900">{i.prompt}</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {i.flags.map((f) => (
                    <li key={f} className={`${TAG_CLASS} ${f === "key" ? TAG_TONE.red : TAG_TONE.amber}`}>
                      {t.flag[f]}
                    </li>
                  ))}
                </ul>
                {i.note && <p className="mt-1 text-neutral-600">{i.note}</p>}
                {i.flags.includes("key") && i.options.length > 0 && (
                  <table className="mt-2 w-full max-w-lg text-xs">
                    <tbody>
                      {i.options.map((o, k) => (
                        <tr key={k}>
                          <td className={`py-0.5 pr-3 ${o.correct ? "font-semibold text-green-800" : "text-neutral-700"}`}>
                            {o.correct ? "✓ " : ""}
                            {o.text}
                          </td>
                          <td className="w-40 py-0.5">
                            <span className="flex items-center gap-2">
                              <span className="h-1.5 flex-1 bg-neutral-100" aria-hidden>
                                <span
                                  className={`block h-1.5 ${o.correct ? "bg-green-700/70" : "bg-neutral-500/60"}`}
                                  style={{ width: `${i.n ? (o.count / i.n) * 100 : 0}%` }}
                                />
                              </span>
                              <span className="w-6 text-right tabular-nums">{o.count}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-neutral-600">{t.itemsNone}</p>
        )}
      </Section>

      <Section title={t.gradingTitle}>
        <p className="text-sm text-neutral-500">{t.gradingHint}</p>
        {grading.checked ? (
          <div className="mt-3 text-sm">
            <p className="text-neutral-700">{t.gradingLine(grading.checked, grading.modelGraded)}</p>
            <dl className="mt-2 grid grid-cols-3 gap-x-4 gap-y-2">
              {(
                [
                  [t.gradingSame, grading.same],
                  [t.gradingHigher, grading.modelHigher],
                  [t.gradingLower, grading.modelLower],
                ] as const
              ).map(([label, n]) => (
                <div key={label}>
                  <dt className="text-neutral-500">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {n}
                    {grading.checked >= 10 && <span className="ml-1.5 text-sm font-normal text-neutral-500">{pctText(n / grading.checked)}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <p className="mt-3 text-sm text-neutral-600">{t.gradingNone}</p>
        )}
      </Section>

      <Section title={t.prepTitle}>
        <p className="text-sm text-neutral-500">{t.prepHint}</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b-2 border-neutral-300 text-left text-[13px] tracking-wide text-neutral-500 uppercase">
              <tr className="align-bottom">
                <th className="py-1.5 text-left font-semibold">{all.impact.quiz}</th>
                <th className="w-24 py-1.5 pl-3 text-right font-semibold">{t.planned}</th>
                <th className="w-20 py-1.5 pl-3 text-right font-semibold">{t.rewritten}</th>
                <th className="w-20 py-1.5 pl-3 text-right font-semibold">{t.unverifiedCol}</th>
                <th className="w-24 py-1.5 pl-3 text-right font-semibold">{t.unusedCol}</th>
                <th className="w-20 py-1.5 pl-3 text-right font-semibold">{t.fallback}</th>
                <th className="w-20 py-1.5 pl-3 text-right font-semibold">{t.cost}</th>
              </tr>
            </thead>
            <tbody>
              {quizzes.map((q) => (
                <tr key={q.session_id} className="border-t border-neutral-200">
                  <td className="py-2 pr-3">
                    <Link href={`/enseignant/sessions/${q.session_id}`} className="underline-offset-2 hover:underline">
                      {multi && `${sectionName(q.section_id)}, `}
                      {q.title}
                    </Link>
                    <span className="block text-[13px] text-neutral-500">{day(q.date)}</span>
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums">{q.planned !== null ? `${q.planned} → ${q.kept}` : q.kept}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{q.rewritten ?? all.impact.none}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{q.unverified || all.impact.none}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{q.status === "closed" && !q.archived ? q.unusedOptions : all.impact.none}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{q.fallbackCalls || all.impact.none}</td>
                  <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">{money(q.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title={t.setsTitle}>
        <p className="text-sm text-neutral-500">{t.setsHint}</p>
        {flaggedSets.length ? (
          <ul className="mt-3 flex flex-col divide-y divide-neutral-200 text-sm">
            {flaggedSets.map((s) => (
              <li key={s.set_id} className="py-2.5">
                <Link href={`/enseignant/sessions/${s.session_id}`} className="font-medium underline-offset-2 hover:underline">
                  {s.title}
                </Link>
                <span className="text-neutral-600">
                  {" · "}
                  {[s.flagged && t.flagged, s.signal === "too_easy" && t.tooEasy, s.signal === "too_hard" && t.tooHard, s.r1.of > 0 && t.recheck(s.r1.n, s.r1.of)].filter(Boolean).join(" · ")}
                </span>
                {s.flagged && s.note && <p className="mt-0.5 text-neutral-600">{s.note}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-neutral-600">{t.setsNone}</p>
        )}
      </Section>
    </div>
  );
}

function Tile({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className="border-t-2 border-neutral-300 pt-2">
      <dt className="text-sm text-neutral-600">{label}</dt>
      <dd className={`mt-0.5 text-3xl font-extrabold ${alert && value > 0 ? "text-red-700" : ""}`}>{value}</dd>
    </div>
  );
}

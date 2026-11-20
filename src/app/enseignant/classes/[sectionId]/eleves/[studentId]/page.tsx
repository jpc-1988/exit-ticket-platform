import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Card } from "@/components/ui";
import { Sparkline } from "@/components/sparkline";
import { TONE_CLASS } from "@/lib/exercises/status";
import { classHistory, type ErrorStatus } from "@/lib/review";
import { localeOf } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";

export const dynamic = "force-dynamic";

const TIER = {
  passed: "bg-green-50 text-green-800",
  fragile: "bg-amber-50 text-amber-800",
  not_understood: "bg-red-50 text-red-800",
} as const;

const STATUS: Record<ErrorStatus, string> = {
  persistent: "bg-red-50 text-red-800",
  not_retested: "bg-neutral-100 text-neutral-700",
  fixed: "bg-green-50 text-green-800",
};

/** One student across the class's quizzes: scores, practice, and what became of each error. */
export default async function StudentHistoryPage({ params }: { params: Promise<{ sectionId: string; studentId: string }> }) {
  const { sectionId, studentId } = await params;
  const { supabase, t: all, lang } = await requireTeacher();
  const t = all.history;
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "America/New_York" });
  const [{ data: section }, { data: student }] = await Promise.all([
    supabase.from("sections").select("id, name, course:courses(id, name)").eq("id", sectionId).maybeSingle(),
    supabase.from("students").select("id, first_name, last_initial, section_id").eq("id", studentId).maybeSingle(),
  ]);
  if (!section?.course || !student || student.section_id !== section.id) notFound();

  const h = (await classHistory(supabase, section.id, requestTime(), lang)).get(student.id);
  const name = `${student.first_name}${student.last_initial ? ` ${student.last_initial}.` : ""}`;
  const quizzes = h?.quizzes ?? [];
  const taken = quizzes.filter((q) => q.pct !== null);
  const avg = taken.length ? taken.reduce((s, q) => s + (q.pct ?? 0), 0) / taken.length : null;
  const order: ErrorStatus[] = ["persistent", "not_retested", "fixed"];
  const errors = [...(h?.errors ?? [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.date.localeCompare(a.date));
  const p = h?.practice;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { href: `/enseignant/classes/${section.id}`, label: section.name },
            { label: name },
          ]}
        />
        <h1 className="text-2xl font-semibold">{name}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          {t.summary(taken.length, avg === null ? null : Math.round(avg), p ?? null)}
        </p>
      </div>

      {!quizzes.length ? (
        <Card>
          <p className="text-sm text-neutral-600">{t.noQuiz}</p>
        </Card>
      ) : (
        <>
          <Card title={all.nav.quiz}>
            {taken.length > 1 && (
              <div className="mb-4 flex items-center gap-3 text-xs text-neutral-500">
                <Sparkline values={quizzes.map((q) => q.pct)} width={260} height={48} label={all.history.sparkLegend} />
                <span>{t.sparkLegend}</span>
              </div>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-neutral-500">
                  <th className="py-2 pr-4 font-medium">{t.date}</th>
                  <th className="py-2 pr-4 font-medium">{t.lesson}</th>
                  <th className="py-2 pr-4 font-medium">{t.score}</th>
                  <th className="py-2 pr-4 font-medium">{t.level}</th>
                  <th className="py-2 font-medium">{t.practice}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {[...quizzes].reverse().map((q) => (
                  <tr key={q.session_id}>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      <Link href={`/enseignant/sessions/${q.session_id}/eleves/${student.id}`} className="underline-offset-2 hover:underline">
                        {day(q.date)}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-neutral-700">{q.title}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{q.absent ? <span className="text-neutral-400">{t.absent}</span> : `${Math.round(q.pct ?? 0)} %`}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {q.tier && q.tier in TIER && (
                        <span className={`rounded px-2 py-0.5 text-xs ${TIER[q.tier as keyof typeof TIER]}`}>{all.tiers[q.tier as keyof typeof TIER]}</span>
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {q.practice ? <span className={`rounded px-2 py-0.5 text-xs ${TONE_CLASS[q.practice.tone]}`}>{q.practice.label}</span> : <span className="text-neutral-400">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-neutral-500">{t.clickDate}</p>
          </Card>

          <Card title={t.errors}>
            {errors.length ? (
              <>
                <ul className="flex flex-col gap-2 text-sm">
                  {errors.map((e) => (
                    <li key={`${e.session_id}|${e.key}`} className="flex flex-wrap items-baseline gap-x-2" title={e.label}>
                      <span className={`rounded px-2 py-0.5 text-xs ${STATUS[e.status]}`}>{t.errorStatus[e.status]}</span>
                      <span>{e.short}</span>
                      <span className="text-xs text-neutral-500">
                        {t.errorMeta(day(e.date), e.settledOn ? day(e.settledOn) : null)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-neutral-500">
                  {t.errorsHint}
                </p>
              </>
            ) : (
              <p className="text-sm text-neutral-600">{t.noErrors}</p>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

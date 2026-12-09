import Link from "next/link";
import { notFound } from "next/navigation";
import { Sparkline } from "@/components/sparkline";
import { StatusBadge } from "@/components/support-panel";
import { Breadcrumb, Section, Tag } from "@/components/ui";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";
import { classHistory, type StudentHistory } from "@/lib/review";
import { requireTeacher } from "@/lib/teacher";

export const dynamic = "force-dynamic";

/** The class roster: each student's last quizzes and follow-up status. A name opens the student's record. */
export default async function ClassRosterPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase, t, lang } = await requireTeacher();
  const locale = localeOf(lang);
  const { data: section } = await supabase
    .from("sections")
    .select("id, name, course:courses(id, name), students(id, first_name, last_initial)")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section?.course) notFound();

  const ids = section.students.map((s) => s.id);
  const [history, { data: support }] = await Promise.all([
    classHistory(supabase, section.id, requestTime(), lang),
    supabase.from("support_status").select("student_id, status").in("student_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const followed = new Map((support ?? []).filter((x) => x.status !== "closed").map((x) => [x.student_id, x.status as "new" | "seen" | "following"]));
  const students = [...section.students].sort((a, b) => `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, locale));
  const head = "py-2 pr-4 text-left text-[13px] font-semibold tracking-wide text-neutral-500 uppercase";

  return (
    <div className="flex flex-col gap-10">
      <header>
        <Breadcrumb
          items={[
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { href: `/enseignant/classes/${section.id}`, label: section.name },
            { label: t.klass.allStudents },
          ]}
        />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{t.klass.allStudents}</h1>
      </header>
      <Section title={section.name} aside={<span className="font-bold text-ink">{t.common.students(students.length)}</span>}>
        {students.length === 0 ? (
          <p className="text-neutral-600">{t.klass.noStudents}</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[520px] text-[15px]">
              <caption className="sr-only">{t.klass.allStudents}</caption>
              <thead>
                <tr className="border-b-2 border-neutral-300">
                  <th scope="col" className={head}>{t.klass.colStudent}</th>
                  <th scope="col" className={head}>{t.klass.colFollow}</th>
                  <th scope="col" className={head}>{t.klass.colTrend}</th>
                  <th scope="col" className={`${head} pr-0 text-right`}>{t.klass.colLastScore}</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} className="border-b border-neutral-200">
                    <th scope="row" className="py-2.5 pr-4 text-left font-medium">
                      <Link href={`/enseignant/classes/${section.id}/eleves/${s.id}`} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
                        {s.first_name} {s.last_initial && `${s.last_initial}.`}
                      </Link>
                    </th>
                    <td className="py-2.5 pr-4">{followed.has(s.id) && <StatusBadge status={followed.get(s.id)!} t={t} />}</td>
                    <td className="py-2.5 pr-4">
                      <Trend h={history.get(s.id)} t={t} />
                    </td>
                    <td className="py-2.5 text-right font-semibold">{lastScore(history.get(s.id))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}

function lastScore(h: StudentHistory | undefined) {
  const taken = (h?.quizzes ?? []).filter((q) => q.pct !== null);
  return taken.length ? `${Math.round(taken.at(-1)!.pct ?? 0)} %` : "—";
}

/** Last 5 scores and errors still there after a review question. */
function Trend({ h, t }: { h: StudentHistory | undefined; t: TeacherDict }) {
  const last = (h?.quizzes ?? []).slice(-5);
  const persistent = (h?.errors ?? []).filter((e) => e.status === "persistent").length;
  return (
    <span className="flex items-center gap-4">
      {last.length > 1 && <Sparkline values={last.map((q) => q.pct)} width={72} height={20} />}
      {persistent > 0 && (
        <span title={t.klass.persistentTitle}>
          <Tag tone="amber">{t.klass.persistent(persistent)}</Tag>
        </span>
      )}
    </span>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

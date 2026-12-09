import { notFound } from "next/navigation";
import { historySummary, StudentHistoryCards } from "@/components/student-history";
import { signalText, SupportPanel } from "@/components/support-panel";
import { Breadcrumb, Section } from "@/components/ui";
import { localeOf } from "@/lib/i18n/teacher";
import { loadSupport, supportOverview } from "@/lib/support";
import { requireSpecialist } from "@/lib/teacher";

export const dynamic = "force-dynamic";

/** One student, for the learning specialist: why they show up, follow-up, and their path across quizzes. */
export default async function SpecialistStudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  const { supabase, user, t, lang } = await requireSpecialist();
  const sp = t.specialist;
  // RLS: only students of classes shared with her are visible.
  const { data: student } = await supabase
    .from("students")
    .select("id, first_name, last_initial, section:sections(id, name, course:courses(name, teacher_id))")
    .eq("id", studentId)
    .maybeSingle();
  if (!student?.section) notFound();
  const section = student.section;

  const [rows, support, { data: teacher }] = await Promise.all([
    supportOverview(supabase, [section.id], requestTime(), lang),
    loadSupport(supabase, student.id, section.id, user.id),
    supabase.from("teachers").select("display_name").eq("id", section.course?.teacher_id ?? "").maybeSingle(),
    supabase.from("access_log").insert({ actor_id: user.id, student_id: student.id, action: "view" }),
  ]);
  const row = rows.find((r) => r.student.id === student.id);
  const name = `${student.first_name}${student.last_initial ? ` ${student.last_initial}.` : ""}`;
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "America/New_York" });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <div>
        <Breadcrumb items={[{ href: "/specialiste", label: sp.title }, { label: name }]} />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{name}</h1>
        <p className="mt-1 text-sm text-neutral-600">{sp.studentLine(section.name, section.course?.name ?? "", teacher?.display_name ?? "")}</p>
        <p className="mt-1 text-sm text-neutral-600">{historySummary(row?.history, t)}</p>
      </div>

      <Section title={sp.signals}>
        {row?.signals.length ? (
          <ul className="flex flex-col gap-1.5 text-sm">
            {row.signals.map((s, i) => (
              <li key={i}>
                {signalText(s, t)} <span className="text-[13px] text-neutral-500">{day(s.date)}</span>
                {s.kind === "referral" && s.detail && <span className="block pl-4 text-neutral-600">« {s.detail} »</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">{sp.noSignal}</p>
        )}
        <p className="mt-3 text-[13px] text-neutral-500">{sp.rules}</p>
      </Section>

      <SupportPanel studentId={student.id} file={support} role="specialist" t={t} lang={lang} />
      <StudentHistoryCards h={row?.history} t={t} lang={lang} quizHref={(id) => `/specialiste/eleves/${student.id}/quiz/${id}`} />
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

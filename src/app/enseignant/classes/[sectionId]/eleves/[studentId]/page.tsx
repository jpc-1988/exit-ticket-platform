import { notFound } from "next/navigation";
import { Breadcrumb } from "@/components/ui";
import { historySummary, StudentHistoryCards } from "@/components/student-history";
import { SupportPanel } from "@/components/support-panel";
import { classHistory } from "@/lib/review";
import { loadSupport } from "@/lib/support";
import { requireTeacher } from "@/lib/teacher";

export const dynamic = "force-dynamic";

/** One student across the class's quizzes: scores, practice, what became of each error, and follow-up with the specialist. */
export default async function StudentHistoryPage({ params }: { params: Promise<{ sectionId: string; studentId: string }> }) {
  const { sectionId, studentId } = await params;
  const { supabase, user, t, lang } = await requireTeacher();
  const [{ data: section }, { data: student }] = await Promise.all([
    supabase.from("sections").select("id, name, course:courses(id, name)").eq("id", sectionId).maybeSingle(),
    supabase.from("students").select("id, first_name, last_initial, section_id").eq("id", studentId).maybeSingle(),
  ]);
  if (!section?.course || !student || student.section_id !== section.id) notFound();

  const [histories, support] = await Promise.all([
    classHistory(supabase, section.id, requestTime(), lang),
    loadSupport(supabase, student.id, section.id, user.id),
  ]);
  const h = histories.get(student.id);
  const name = `${student.first_name}${student.last_initial ? ` ${student.last_initial}.` : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <div>
        <Breadcrumb
          items={[
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { href: `/enseignant/classes/${section.id}`, label: section.name },
            { label: name },
          ]}
        />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{name}</h1>
        <p className="mt-1 text-sm text-neutral-600">{historySummary(h, t)}</p>
      </div>

      <StudentHistoryCards h={h} t={t} lang={lang} quizHref={(id) => `/enseignant/sessions/${id}/eleves/${student.id}`} />
      <SupportPanel studentId={student.id} file={support} role="teacher" t={t} lang={lang} />
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/evidence-buttons";
import { Breadcrumb } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";

/** The level and the classes chosen (?classe=…), shared by the results and AI-quality pages. */
export async function loadReportScope(courseId: string, classe: string | undefined) {
  const ctx = await requireTeacher();
  const { data: course } = await ctx.supabase.from("courses").select("id, name, sections(id, name)").eq("id", courseId).maybeSingle();
  if (!course) notFound();
  const sections = [...course.sections].sort((a, b) => a.name.localeCompare(b.name, ctx.lang));
  const chosen = sections.find((s) => s.id === classe);
  return { ...ctx, course, sections, chosen, sectionIds: chosen ? [chosen.id] : sections.map((s) => s.id) };
}

export function ReportHeader({
  course,
  sections,
  chosen,
  page,
  title,
  intro,
  t,
}: {
  course: { id: string; name: string };
  sections: { id: string; name: string }[];
  chosen: { id: string; name: string } | undefined;
  page: "bilan" | "qualite";
  title: string;
  intro?: React.ReactNode;
  t: Awaited<ReturnType<typeof requireTeacher>>["t"];
}) {
  const href = (p: string, c?: string) => `/enseignant/cours/${course.id}/${p}${c ? `?classe=${c}` : ""}`;
  const chip = (on: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm ${on ? "bg-blue-700 font-medium text-white" : "text-neutral-700 hover:bg-neutral-100"}`;
  return (
    <div className="flex flex-col gap-4">
      <div className="print:hidden">
        <Breadcrumb items={[{ href: "/enseignant", label: t.nav.myLevels }, { href: `/enseignant/cours/${course.id}`, label: course.name }, { label: page === "bilan" ? t.impact.tab : t.impact.qualityTab }]} />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          {chosen && <p className="text-neutral-600">{chosen.name}</p>}
        </div>
        <div className="print:hidden">
          <PrintButton label={t.impact.print} />
        </div>
      </div>
      {intro}
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <nav className="flex gap-1 rounded-xl bg-white p-1" aria-label={t.klass.reportLink}>
          <Link href={href("bilan", chosen?.id)} className={chip(page === "bilan")} aria-current={page === "bilan" ? "page" : undefined}>
            {t.impact.tab}
          </Link>
          <Link href={href("qualite", chosen?.id)} className={chip(page === "qualite")} aria-current={page === "qualite" ? "page" : undefined}>
            {t.impact.qualityTab}
          </Link>
        </nav>
        {sections.length > 1 && (
          <nav className="flex flex-wrap gap-1 rounded-xl bg-white p-1" aria-label={t.level.classes}>
            <Link href={href(page)} className={chip(!chosen)}>
              {t.impact.allClasses}
            </Link>
            {sections.map((s) => (
              <Link key={s.id} href={href(page, s.id)} className={chip(chosen?.id === s.id)}>
                {s.name}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}

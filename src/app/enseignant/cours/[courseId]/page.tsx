import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone, Field } from "@/components/ui";
import { languageName } from "@/lib/i18n/languages";
import { requireTeacher } from "@/lib/teacher";
import { createSection, createUnit, deleteCourse, deleteUnit, renameCourse } from "../../actions";

export default async function LevelPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const { supabase, t, lang } = await requireTeacher();

  const { data: course } = await supabase
    .from("courses")
    .select("id, name, units(id, title, position, slides(count)), sections(id, name, class_code, language, students(count))")
    .eq("id", courseId)
    .maybeSingle();
  if (!course) notFound();

  const units = [...course.units].sort((a, b) => a.position - b.position);
  const sections = [...course.sections].sort((a, b) => a.name.localeCompare(b.name, lang));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <Breadcrumb items={[{ href: "/enseignant", label: t.nav.myLevels }, { label: course.name }]} />
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-semibold">{course.name}</h1>
          <Link href={`/enseignant/cours/${course.id}/bilan`} className="text-sm font-medium text-blue-800 underline-offset-2 hover:underline">
            {t.klass.reportLink}
          </Link>
        </div>
      </div>

      <Card title={t.level.classes}>
        {sections.length > 0 ? (
          <ul className="mb-4 divide-y divide-neutral-100">
            {sections.map((s) => {
              const n = s.students[0]?.count ?? 0;
              return (
                <li key={s.id}>
                  <Link
                    href={`/enseignant/classes/${s.id}`}
                    className="flex items-center justify-between gap-4 py-3 hover:text-neutral-600"
                  >
                    <span className="font-medium">{s.name}</span>
                    <span className="text-sm text-neutral-500">
                      {t.level.classLine(s.class_code, n, languageName(s.language))}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-neutral-600">{t.level.noClass}</p>
        )}
        <form action={createSection.bind(null, course.id)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t.level.newClass} name="name" placeholder={t.level.newClassPlaceholder} required />
          </div>
          <Button type="submit" variant="secondary">
            {t.level.addClass}
          </Button>
        </form>
      </Card>

      <Card title={t.level.units}>
        <p className="mb-4 text-sm text-neutral-600">{t.level.unitsShared}</p>
        {units.length > 0 ? (
          <ol className="mb-4 divide-y divide-neutral-100">
            {units.map((u, i) => {
              const n = u.slides[0]?.count ?? 0;
              return (
                <li key={u.id} className="flex items-center justify-between gap-4 py-3">
                  <Link href={`/enseignant/unites/${u.id}`} className="hover:text-neutral-600">
                    <span className="mr-2 text-neutral-400">{i + 1}.</span>
                    <span className="font-medium underline-offset-2 hover:underline">{u.title}</span>
                    <span className="ml-2 text-sm text-neutral-500">
                      {n ? t.common.slides(n) : t.level.noSlides}
                    </span>
                  </Link>
                  <form action={deleteUnit.bind(null, u.id, course.id)}>
                    <Button variant="link" type="submit">
                      {t.common.remove}
                    </Button>
                  </form>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mb-4 text-sm text-neutral-600">
            {t.level.noUnit}
          </p>
        )}
        <form action={createUnit.bind(null, course.id)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t.level.newUnit} name="title" placeholder={t.level.newUnitPlaceholder} required />
          </div>
          <Button type="submit" variant="secondary">
            {t.level.addUnit}
          </Button>
        </form>
      </Card>

      <details className="rounded-2xl bg-white p-5 sm:p-6">
        <summary className="cursor-pointer text-sm font-medium">{t.level.rename}</summary>
        <form action={renameCourse.bind(null, course.id)} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t.home.levelName} name="name" defaultValue={course.name} required />
          </div>
          <Button type="submit" variant="secondary">
            {t.common.save}
          </Button>
        </form>
      </details>

      <DangerZone
        label={t.level.deleteLevel}
        description={t.level.deleteLevelWhat}
        action={deleteCourse.bind(null, course.id)}
        lang={lang}
      />
    </div>
  );
}

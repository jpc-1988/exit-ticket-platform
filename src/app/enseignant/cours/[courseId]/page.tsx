import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone, Field } from "@/components/ui";
import { languageName } from "@/lib/i18n/languages";
import { requireTeacher } from "@/lib/teacher";
import { createSection, createUnit, deleteCourse, deleteUnit, renameCourse } from "../../actions";

export default async function LevelPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const { supabase } = await requireTeacher();

  const { data: course } = await supabase
    .from("courses")
    .select("id, name, units(id, title, position, slides(count)), sections(id, name, class_code, language, students(count))")
    .eq("id", courseId)
    .maybeSingle();
  if (!course) notFound();

  const units = [...course.units].sort((a, b) => a.position - b.position);
  const sections = [...course.sections].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <Breadcrumb items={[{ href: "/enseignant", label: "Mes niveaux" }, { label: course.name }]} />
        <h1 className="text-2xl font-semibold">{course.name}</h1>
      </div>

      <Card title="Classes">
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
                      code <span className="tabular-nums tracking-wide">{s.class_code}</span> · {n} élève{n > 1 ? "s" : ""} ·{" "}
                      {languageName(s.language)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-neutral-600">Aucune classe. Ajoutez vos sections (ex. 8A, 8B).</p>
        )}
        <form action={createSection.bind(null, course.id)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Nouvelle classe" name="name" placeholder="ex. 8A" required />
          </div>
          <Button type="submit" variant="secondary">
            Ajouter la classe
          </Button>
        </form>
      </Card>

      <Card title="Unités">
        <p className="mb-4 text-sm text-neutral-600">Partagées par toutes les classes de ce niveau.</p>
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
                      {n ? `${n} diapositive${n > 1 ? "s" : ""}` : "pas encore de diaporama"}
                    </span>
                  </Link>
                  <form action={deleteUnit.bind(null, u.id, course.id)}>
                    <Button variant="link" type="submit">
                      Retirer
                    </Button>
                  </form>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mb-4 text-sm text-neutral-600">
            Aucune unité. Créez-en une, puis ouvrez-la pour y déposer le diaporama et les documents.
          </p>
        )}
        <form action={createUnit.bind(null, course.id)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Nouvelle unité" name="title" placeholder="ex. Les causes de la Première Guerre mondiale" required />
          </div>
          <Button type="submit" variant="secondary">
            Ajouter l&apos;unité
          </Button>
        </form>
      </Card>

      <details className="rounded-2xl bg-white p-5 sm:p-6">
        <summary className="cursor-pointer text-sm font-medium">Renommer le niveau</summary>
        <form action={renameCourse.bind(null, course.id)} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Nom du niveau" name="name" defaultValue={course.name} required />
          </div>
          <Button type="submit" variant="secondary">
            Enregistrer
          </Button>
        </form>
      </details>

      <DangerZone
        label="Supprimer ce niveau"
        description="Supprime le niveau, ses unités, ses classes, ses élèves et tous leurs résultats."
        action={deleteCourse.bind(null, course.id)}
      />
    </div>
  );
}

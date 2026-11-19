import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone, Field } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { createSection, createUnit, deleteCourse, deleteUnit } from "../../actions";
import { SettingsForm } from "./settings-form";

export default async function CoursePage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const { supabase } = await requireTeacher();

  const { data: course } = await supabase
    .from("courses")
    .select(
      "id, name, passed_threshold, fragile_threshold, quiz_minutes, quiz_items, units(id, title, position), sections(id, name, class_code, students(count))",
    )
    .eq("id", courseId)
    .maybeSingle();
  if (!course) notFound();

  const units = [...course.units].sort((a, b) => a.position - b.position);
  const sections = [...course.sections].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb items={[{ href: "/enseignant", label: "Mes cours" }, { label: course.name }]} />
        <h1 className="text-2xl font-semibold">{course.name}</h1>
      </div>

      <Card title="Classes">
        {sections.length > 0 ? (
          <ul className="mb-4 divide-y divide-neutral-100">
            {sections.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/enseignant/classes/${s.id}`}
                  className="flex items-center justify-between gap-4 py-3 hover:text-neutral-600"
                >
                  <span className="font-medium">{s.name}</span>
                  <span className="text-sm text-neutral-500">
                    code <span className="font-mono">{s.class_code}</span> · {s.students[0]?.count ?? 0} élèves
                  </span>
                </Link>
              </li>
            ))}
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
        {units.length > 0 ? (
          <ol className="mb-4 divide-y divide-neutral-100">
            {units.map((u, i) => (
              <li key={u.id} className="flex items-center justify-between gap-4 py-3">
                <Link href={`/enseignant/unites/${u.id}`} className="hover:text-neutral-600">
                  <span className="mr-2 text-neutral-400">{i + 1}.</span>
                  <span className="font-medium underline-offset-2 hover:underline">{u.title}</span>
                </Link>
                <form action={deleteUnit.bind(null, u.id, course.id)}>
                  <Button variant="link" type="submit">
                    Retirer
                  </Button>
                </form>
              </li>
            ))}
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

      <Card title="Réglages du cours">
        <SettingsForm
          courseId={course.id}
          defaults={{
            name: course.name,
            passedThreshold: course.passed_threshold,
            fragileThreshold: course.fragile_threshold,
            quizMinutes: course.quiz_minutes,
            quizItems: course.quiz_items,
          }}
        />
      </Card>

      <DangerZone
        label="Supprimer ce cours"
        description="Supprime le cours, ses unités, ses classes, ses élèves et tous leurs résultats."
        action={deleteCourse.bind(null, course.id)}
      />
    </div>
  );
}

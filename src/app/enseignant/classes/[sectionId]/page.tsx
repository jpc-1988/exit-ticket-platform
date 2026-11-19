import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { deleteSection, regenerateStudentCode, removeStudent } from "../../actions";
import { RosterImportForm } from "./roster-import-form";

export default async function SectionPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase } = await requireTeacher();

  const { data: section } = await supabase
    .from("sections")
    .select("id, name, class_code, course:courses(id, name), students(id, first_name, last_initial, login_code)")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section || !section.course) notFound();

  const students = [...section.students].sort((a, b) =>
    `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, "fr"),
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: "Mes cours" },
            { href: `/enseignant/cours/${section.course.id}`, label: section.course.name },
            { label: section.name },
          ]}
        />
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="text-2xl font-semibold">{section.name}</h1>
          <p className="text-sm text-neutral-600">
            Code de la classe : <span className="font-mono text-lg font-semibold text-neutral-900">{section.class_code}</span>
          </p>
        </div>
      </div>

      <Card
        title={`Élèves (${students.length})`}
        action={
          students.length > 0 && (
            <Link
              href={`/enseignant/classes/${section.id}/cartes`}
              className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
            >
              Imprimer les cartes
            </Link>
          )
        }
      >
        {students.length > 0 ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-neutral-500">
                <th className="py-2 font-medium">Élève</th>
                <th className="py-2 font-medium">Code personnel</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {students.map((s) => (
                <tr key={s.id}>
                  <td className="py-2">
                    {s.first_name} {s.last_initial && `${s.last_initial}.`}
                  </td>
                  <td className="py-2 font-mono">{s.login_code}</td>
                  <td className="py-2">
                    <div className="flex justify-end gap-4">
                      <form action={regenerateStudentCode.bind(null, s.id, section.id)}>
                        <Button variant="link" type="submit">
                          Nouveau code
                        </Button>
                      </form>
                      <form action={removeStudent.bind(null, s.id, section.id)}>
                        <Button variant="link" type="submit">
                          Retirer
                        </Button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-neutral-600">Aucun élève. Collez votre liste ci-dessous.</p>
        )}
      </Card>

      <Card title="Ajouter des élèves">
        <RosterImportForm sectionId={section.id} />
      </Card>

      <DangerZone
        label="Supprimer cette classe"
        description="Supprime la classe, ses élèves et tous leurs résultats."
        action={deleteSection.bind(null, section.id, section.course.id)}
      />
    </div>
  );
}

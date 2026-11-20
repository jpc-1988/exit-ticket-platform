import Link from "next/link";
import { Button, Card, Field } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { createCourse } from "./actions";

export const metadata = { title: "Mes niveaux · Exit Ticket" };

export default async function TeacherHome() {
  const { supabase, user } = await requireTeacher();
  const [{ data: teacher }, { data: courses }] = await Promise.all([
    supabase.from("teachers").select("display_name").eq("id", user.id).single(),
    supabase
      .from("courses")
      .select("id, name, grade_level, units(count), sections(count)")
      .order("created_at"),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <h1 className="text-2xl font-semibold">
        Bonjour{teacher?.display_name ? `, ${teacher.display_name}` : ""}
      </h1>

      <Card title="Mes niveaux">
        {courses && courses.length > 0 ? (
          <ul className="divide-y divide-neutral-100">
            {courses.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/enseignant/cours/${c.id}`}
                  className="flex items-center justify-between gap-4 py-3 hover:text-neutral-600"
                >
                  <span className="font-medium">{c.name}</span>
                  <span className="text-sm text-neutral-500">
                    {plural(c.units[0]?.count ?? 0, "unité")} · {plural(c.sections[0]?.count ?? 0, "classe")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">Aucun niveau pour l&apos;instant. Créez-en un par année que vous enseignez (ex. Grade 8).</p>
        )}
      </Card>

      <Card title="Nouveau niveau">
        <form action={createCourse} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Nom du niveau" name="name" placeholder="ex. Humanities — Grade 8" required />
          </div>
          <div className="sm:w-28">
            <Field label="Grade" name="gradeLevel" type="number" min={1} max={12} placeholder="8" />
          </div>
          <Button type="submit">Créer</Button>
        </form>
      </Card>
    </div>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

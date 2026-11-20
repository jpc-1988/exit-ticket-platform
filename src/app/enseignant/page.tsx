import Link from "next/link";
import { Button, Card, Field } from "@/components/ui";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { createCourse, setTeacherLanguage } from "./actions";

export async function generateMetadata() {
  const { t } = await requireTeacher();
  return { title: `${t.home.title} · Exit Ticket` };
}

export default async function TeacherHome() {
  const { supabase, user, t, lang } = await requireTeacher();
  const [{ data: teacher }, { data: courses }] = await Promise.all([
    supabase.from("teachers").select("display_name").eq("id", user.id).single(),
    supabase
      .from("courses")
      .select("id, name, grade_level, units(count), sections(count)")
      .order("created_at"),
  ]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{t.home.hello(teacher?.display_name ?? "")}</h1>
        <form action={setTeacherLanguage} className="flex flex-col items-end gap-1">
          <span className="text-sm text-neutral-600">{t.home.language}</span>
          <div className="flex gap-1 rounded-xl bg-white p-1">
            {TEACHER_LANGUAGES.map((l) => (
              <button
                key={l}
                type="submit"
                name="language"
                value={l}
                aria-pressed={l === lang}
                className={`rounded-lg px-3 py-1.5 text-sm ${l === lang ? "bg-blue-700 font-medium text-white" : "text-neutral-700 hover:bg-neutral-100"}`}
              >
                {TEACHER_LANGUAGE_NAMES[l]}
              </button>
            ))}
          </div>
        </form>
      </div>
      <p className="-mt-3 max-w-2xl text-sm text-neutral-600">{t.home.languageHint}</p>

      <Card title={t.home.levels}>
        {courses && courses.length > 0 ? (
          <ul>
            {courses.map((c) => (
              <li key={c.id} className="border-t border-neutral-200 first:border-t-0">
                <Link href={`/enseignant/cours/${c.id}`} className="flex items-center justify-between gap-4 py-3 hover:text-blue-800">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-sm text-neutral-500">
                    {t.home.units(c.units[0]?.count ?? 0)}, {t.home.classes(c.sections[0]?.count ?? 0)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">{t.home.none}</p>
        )}
      </Card>

      <Card title={t.home.newLevel}>
        <form action={createCourse} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t.home.levelName} name="name" placeholder={t.home.levelPlaceholder} required />
          </div>
          <div className="sm:w-28">
            <Field label={t.home.grade} name="gradeLevel" type="number" min={1} max={12} placeholder="8" />
          </div>
          <Button type="submit">{t.home.create}</Button>
        </form>
      </Card>
    </div>
  );
}

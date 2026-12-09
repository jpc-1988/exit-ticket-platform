import { Breadcrumb, Button, Section, Field, Notice } from "@/components/ui";
import { DELETE_WORDS, localeOf } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { closeYear } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await requireTeacher();
  return { title: `${t.yearEnd.title} · Exit Ticket` };
}

/** End of the school year: delete the students of the ticked classes, keep quizzes and anonymous statistics. */
export default async function YearEndPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  const { done, error } = await searchParams;
  const { supabase, t: all, lang } = await requireTeacher();
  const t = all.yearEnd;
  const [{ data: courses }, { data: closures }] = await Promise.all([
    supabase.from("courses").select("id, name, sections(id, name, students(count), sessions(status))").order("created_at"),
    supabase.from("year_closures").select("closed_at, sections, students").order("closed_at", { ascending: false }),
  ]);
  const classes = (courses ?? []).flatMap((c) =>
    c.sections.map((s) => ({
      id: s.id,
      label: `${c.name}, ${s.name}`,
      students: s.students[0]?.count ?? 0,
      quizzes: s.sessions.filter((q) => q.status === "closed").length,
    })),
  );
  const withStudents = classes.filter((c) => c.students > 0);
  const word = DELETE_WORDS[lang as keyof typeof DELETE_WORDS] ?? DELETE_WORDS.fr;
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { dateStyle: "long", timeZone: "America/New_York" });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10">
      <div>
        <Breadcrumb items={[{ href: "/enseignant", label: all.nav.myLevels }, { label: t.title }]} />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{t.title}</h1>
        <p className="mt-1 text-sm text-neutral-600">{t.intro}</p>
      </div>

      {done !== undefined && <Notice tone="success">{t.done(Number(done) || 0)}</Notice>}
      {error === "none" && <Notice tone="error">{t.noneSelected}</Notice>}
      {error === "confirm" && <Notice tone="error">{all.common.typeToConfirm(t.confirm, word)}</Notice>}

      <div className="grid gap-6 sm:grid-cols-2">
        <Section title={t.deletedTitle}>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-neutral-800">
            {t.deleted.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Section>
        <Section title={t.keptTitle}>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-neutral-800">
            {t.kept.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title={t.classes}>
        {withStudents.length ? (
          <form action={closeYear} className="flex flex-col gap-5">
            <ul className="flex flex-col divide-y divide-neutral-200">
              {withStudents.map((c) => (
                <li key={c.id}>
                  <label className="flex items-start gap-3 py-2.5 text-sm">
                    <input type="checkbox" name="section" value={c.id} defaultChecked className="mt-0.5 h-4 w-4 accent-red-700" />
                    <span>
                      <span className="font-medium">{c.label}</span>
                      <span className="block text-neutral-600">{t.classLine(c.students, c.quizzes)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field label={all.common.typeToConfirm(t.confirm, word)} name="confirm" autoComplete="off" pattern={word} required />
              </div>
              <Button variant="danger" type="submit">
                {t.submit}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-neutral-600">{t.nothing}</p>
        )}
      </Section>

      {closures && closures.length > 0 && (
        <Section title={t.history}>
          <ul className="flex flex-col gap-1 text-sm text-neutral-700">
            {closures.map((c) => (
              <li key={c.closed_at}>{t.historyLine(day(c.closed_at), c.sections, c.students)}</li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

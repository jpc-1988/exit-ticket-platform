import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Breadcrumb } from "@/components/ui";
import { uiLanguage } from "@/lib/i18n/languages";
import { studentDict } from "@/lib/i18n/student";
import { requireTeacher } from "@/lib/teacher";
import { PrintButton } from "./print-button";

export default async function StudentCardsPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase, t: tt } = await requireTeacher();

  const { data: section } = await supabase
    .from("sections")
    .select("id, name, class_code, language, students(id, first_name, last_initial, login_code)")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) notFound();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  // Cards speak the class's language, and the URL opens the login page in it.
  const t = studentDict(section.language);
  const lang = uiLanguage(section.language);
  const loginUrl = `${host}/eleve/connexion${lang === "fr" ? "" : `?lang=${lang}`}`;

  const students = [...section.students].sort((a, b) =>
    `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, "fr"),
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <Breadcrumb
            items={[
              { href: `/enseignant/classes/${section.id}`, label: section.name },
              { label: tt.cards.crumb },
            ]}
          />
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{tt.cards.title(section.name)}</h1>
          <p className="mt-1 text-sm text-neutral-600">{tt.cards.hint}</p>
        </div>
        <PrintButton label={tt.cards.print} />
      </div>

      <div className="grid grid-cols-2 gap-3 print:gap-0">
        {students.map((s) => (
          <div
            key={s.id}
            className="break-inside-avoid border-2 border-dashed border-neutral-300 bg-white p-4 print:border-neutral-400"
          >
            <p className="text-lg font-semibold">
              {s.first_name} {s.last_initial && `${s.last_initial}.`}
            </p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-neutral-500">{t.classCode}</dt>
              <dd className="tabular-nums tracking-wide text-base font-semibold">{section.class_code}</dd>
              <dt className="text-neutral-500">{t.myCode}</dt>
              <dd className="tabular-nums tracking-wide text-base font-semibold">{s.login_code}</dd>
            </dl>
            <p className="mt-3 text-[13px] text-neutral-500">{loginUrl}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

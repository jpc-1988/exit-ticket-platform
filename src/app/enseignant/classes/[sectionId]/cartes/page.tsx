import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Breadcrumb } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { PrintButton } from "./print-button";

export default async function StudentCardsPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase } = await requireTeacher();

  const { data: section } = await supabase
    .from("sections")
    .select("id, name, class_code, students(id, first_name, last_initial, login_code)")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) notFound();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const loginUrl = `${host}/eleve/connexion`;

  const students = [...section.students].sort((a, b) =>
    `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, "fr"),
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <Breadcrumb
            items={[
              { href: `/enseignant/classes/${section.id}`, label: section.name },
              { label: "Cartes" },
            ]}
          />
          <h1 className="text-2xl font-semibold">Cartes de connexion · {section.name}</h1>
          <p className="mt-1 text-sm text-neutral-600">À imprimer, découper et distribuer.</p>
        </div>
        <PrintButton />
      </div>

      <div className="grid grid-cols-2 gap-3 print:gap-0">
        {students.map((s) => (
          <div
            key={s.id}
            className="break-inside-avoid rounded-lg border-2 border-dashed border-neutral-300 bg-white p-4 print:rounded-none print:border-neutral-400"
          >
            <p className="text-lg font-semibold">
              {s.first_name} {s.last_initial && `${s.last_initial}.`}
            </p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-neutral-500">Code de la classe</dt>
              <dd className="font-mono text-base font-semibold">{section.class_code}</dd>
              <dt className="text-neutral-500">Mon code</dt>
              <dd className="font-mono text-base font-semibold">{s.login_code}</dd>
            </dl>
            <p className="mt-3 text-xs text-neutral-500">{loginUrl}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

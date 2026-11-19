import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { deleteSection, regenerateStudentCode, removeStudent, resolveFlag } from "../../actions";
import { ClassSettingsForm } from "./class-settings-form";
import { PrepareQuizForm } from "./prepare-quiz-form";
import { RosterImportForm } from "./roster-import-form";

// Quiz generation (two model passes + checks) runs in this route's Server Action.
export const maxDuration = 300;

const STATUS_LABELS = {
  draft: "Brouillon",
  generating: "En préparation…",
  ready: "Prêt à lancer",
  open: "En cours",
  closed: "Terminé",
  failed: "Échec",
} as const;

export default async function SectionPage({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = await params;
  const { supabase, user } = await requireTeacher();

  const { data: section } = await supabase
    .from("sections")
    .select(
      "id, name, class_code, current_unit_id, last_slide_covered, language, passed_threshold, fragile_threshold, quiz_minutes, quiz_items, short_items, difficulty, course:courses(id, name, units(id, title, position, slides(count), materials(id, title, kind))), students(id, first_name, last_initial, login_code), sessions(id, status, slide_from, slide_to, created_at, unit:units(title))",
    )
    .eq("id", sectionId)
    .maybeSingle();
  if (!section || !section.course) notFound();

  const students = [...section.students].sort((a, b) =>
    `${a.first_name} ${a.last_initial}`.localeCompare(`${b.first_name} ${b.last_initial}`, "fr"),
  );

  // To follow up: two failed re-checks, and mandatory practice past its due date.
  const studentIds = section.students.map((st) => st.id);
  const sessionIds = section.sessions.map((q) => q.id);
  const [{ data: flags }, { data: late }, { data: badExercises }] = await Promise.all([
    supabase
      .from("flags")
      .select("id, created_at, student_id")
      .eq("kind", "recheck_failed")
      .is("resolved_at", null)
      .in("student_id", studentIds.length ? studentIds : ["00000000-0000-0000-0000-000000000000"]),
    supabase
      .from("assignments")
      .select("id, student_id, due_at, status, set:exercise_sets!inner(mandatory, objective_key, session:sessions(id, created_at))")
      .eq("set.mandatory", true)
      .neq("status", "completed")
      .lt("due_at", new Date().toISOString())
      .in("student_id", studentIds.length ? studentIds : ["00000000-0000-0000-0000-000000000000"]),
    supabase
      .from("flags")
      .select("id, session_id, note")
      .eq("kind", "bad_exercise")
      .is("resolved_at", null)
      .in("session_id", sessionIds.length ? sessionIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const studentName = (id: string | null) => {
    const st = section.students.find((x) => x.id === id);
    return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
  };
  const followUps = [
    ...(badExercises ?? []).map((f) => ({
      id: f.id,
      flag: true,
      text: `Exercice publié malgré un signalement du vérificateur. ${f.note ?? ""}`,
      href: f.session_id ? `/enseignant/sessions/${f.session_id}` : null,
    })),
    ...(flags ?? []).map((f) => ({ id: f.id, flag: true, text: `${studentName(f.student_id)} : deux vérifications échouées après les exercices obligatoires.`, href: null as string | null })),
    ...(late ?? []).map((a) => ({
      id: a.id,
      flag: false,
      text: `${studentName(a.student_id)} : exercice obligatoire non terminé, échéance passée${a.set?.session ? ` (quiz du ${new Date(a.set.session.created_at).toLocaleDateString("fr-FR", { timeZone: "America/New_York" })})` : ""}.`,
      href: a.set?.session ? `/enseignant/sessions/${a.set.session.id}` : null,
    })),
  ];

  const units = [...section.course.units]
    .sort((a, b) => a.position - b.position)
    .map((u) => ({
      id: u.id,
      title: u.title,
      slideCount: u.slides[0]?.count ?? 0,
      documents: u.materials.filter((m) => m.kind !== "slides").map((m) => ({ id: m.id, title: m.title, kind: m.kind })),
    }))
    .filter((u) => u.slideCount > 0);
  const defaultUnit = units.find((u) => u.id === section.current_unit_id) ?? units[0];
  const sessions = [...section.sessions].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: "Mes niveaux" },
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

      <details className="rounded-lg border border-neutral-200 bg-white p-5" open={!section.sessions.length}>
        <summary className="cursor-pointer font-semibold">
          Réglages de la classe
          <span className="ml-3 text-xs font-normal text-neutral-500">
            valeurs par défaut de chaque quiz, modifiables quiz par quiz
          </span>
        </summary>
        <div className="mt-4">
          <ClassSettingsForm
            sectionId={section.id}
            defaults={{
              language: section.language,
              passedThreshold: section.passed_threshold,
              fragileThreshold: section.fragile_threshold,
              quizMinutes: section.quiz_minutes,
              quizItems: section.quiz_items,
              shortItems: section.short_items,
              difficulty: section.difficulty as "accessible" | "standard" | "exigeant",
            }}
          />
        </div>
      </details>

      {followUps.length > 0 && (
        <Card title={`À suivre (${followUps.length})`}>
          <ul className="flex flex-col gap-2 text-sm">
            {followUps.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-4">
                {f.href ? (
                  <Link href={f.href} className="hover:underline">{f.text}</Link>
                ) : (
                  <span>{f.text}</span>
                )}
                {f.flag && (
                  <form action={resolveFlag.bind(null, f.id, section.id)}>
                    <Button variant="link" type="submit">Traité</Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Quiz de fin de cours">
        {defaultUnit ? (
          <PrepareQuizForm
            sectionId={section.id}
            teacherId={user.id}
            classSettings={{
              language: section.language,
              passedThreshold: section.passed_threshold,
              fragileThreshold: section.fragile_threshold,
              quizMinutes: section.quiz_minutes,
              quizItems: section.quiz_items,
              shortItems: section.short_items,
              difficulty: section.difficulty as "accessible" | "standard" | "exigeant",
            }}
            units={units}
            defaultUnitId={defaultUnit.id}
            defaultFrom={section.current_unit_id === defaultUnit.id ? section.last_slide_covered + 1 : 1}
          />
        ) : (
          <p className="text-sm text-neutral-600">
            Déposez d&apos;abord le diaporama d&apos;une unité (page du cours → unité).
          </p>
        )}
        {sessions.length > 0 && (
          <ul className="mt-6 divide-y divide-neutral-100 border-t border-neutral-100 text-sm">
            {sessions.map((q) => (
              <li key={q.id}>
                <Link href={`/enseignant/sessions/${q.id}`} className="flex items-center justify-between gap-4 py-2 hover:text-neutral-600">
                  <span>
                    {new Date(q.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "America/New_York" })} ·{" "}
                    {q.unit?.title} · diapos {q.slide_from}–{q.slide_to}
                  </span>
                  <span className={q.status === "failed" ? "text-red-700" : "text-neutral-500"}>{STATUS_LABELS[q.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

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

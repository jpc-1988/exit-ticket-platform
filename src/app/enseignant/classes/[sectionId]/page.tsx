import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card, DangerZone } from "@/components/ui";
import { requireTeacher } from "@/lib/teacher";
import { deleteSection, regenerateStudentCode, removeStudent, resolveFlag } from "../../actions";
import { ClassSettingsForm } from "./class-settings-form";
import { after } from "next/server";
import { BriefCard } from "@/components/brief-card";
import { Sparkline } from "@/components/sparkline";
import { briefDue, writeBrief, type Brief } from "@/lib/brief";
import { createAdminClient } from "@/lib/supabase/admin";
import { studentsToSee } from "@/lib/to-see";
import { classHistory, reviewCandidates, type StudentHistory } from "@/lib/review";
import { PrepareQuizForm, type QuizDraft } from "./prepare-quiz-form";
import { RemoveQuizButton } from "./remove-quiz-button";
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

  // To follow up: students to see (two failed re-checks), mandatory practice not done, faulty exercises.
  const studentIds = section.students.map((st) => st.id);
  const sessionIds = section.sessions.map((q) => q.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const [{ data: flags }, { data: pendingWork }, { data: badExercises }] = await Promise.all([
    supabase
      .from("flags")
      .select("id, created_at, student_id, session_id, details")
      .eq("kind", "recheck_failed")
      .is("resolved_at", null)
      .in("student_id", studentIds.length ? studentIds : none)
      .order("created_at", { ascending: false }),
    supabase
      .from("assignments")
      .select("id, student_id, due_at, status, set:exercise_sets!inner(mandatory, session:sessions(id, created_at, slide_from, slide_to))")
      .eq("set.mandatory", true)
      .eq("optional", false)
      .neq("status", "completed")
      .in("student_id", studentIds.length ? studentIds : none),
    supabase
      .from("flags")
      .select("id, session_id, note")
      .eq("kind", "bad_exercise")
      .is("resolved_at", null)
      .in("session_id", sessionIds.length ? sessionIds : none),
  ]);
  const studentName = (id: string | null) => {
    const st = section.students.find((x) => x.id === id);
    return st ? `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}` : "?";
  };
  const quizDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "America/New_York" });
  const dueFmt = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });
  const nowMs = nowTime();
  const toSee = (flags ?? []).map((f) => ({
    id: f.id,
    name: studentName(f.student_id),
    href: f.session_id ? `/enseignant/sessions/${f.session_id}/eleves/${f.student_id}` : null,
    persistent: (f.details as { persistent?: string } | null)?.persistent ?? null,
  }));
  const notDone = (pendingWork ?? [])
    .map((a) => ({
      id: a.id,
      name: studentName(a.student_id),
      started: a.status === "in_progress",
      late: a.due_at ? Date.parse(a.due_at) < nowMs : false,
      due: a.due_at,
      quiz: a.set?.session ? `${quizDate(a.set.session.created_at)}, diapos ${a.set.session.slide_from}–${a.set.session.slide_to}` : null,
      href: a.set?.session ? `/enseignant/sessions/${a.set.session.id}/eleves/${a.student_id}` : null,
    }))
    .sort((x, y) => Number(y.late) - Number(x.late) || x.name.localeCompare(y.name, "fr"));

  const history = await classHistory(supabase, section.id, nowMs);

  // Brief of the latest closed quiz, for the next class with this group.
  const { data: lastClosed } = await supabase
    .from("sessions")
    .select("id, status, created_at, due_at, brief, brief_stage, brief_claimed_at")
    .eq("section_id", section.id)
    .eq("status", "closed")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const briefWanted = lastClosed ? briefDue(lastClosed, nowMs) : null;
  if (lastClosed && briefWanted) after(() => writeBrief(createAdminClient(), lastClosed.id, briefWanted).catch((e) => console.error(e)));
  // On this page the students to see are in « À suivre » just below; only review results are added here.
  const lastToSee = lastClosed ? (await studentsToSee(supabase, lastClosed.id, nowMs)).filter((s) => s.why.includes("après révision")) : [];

  const reviewOpts = (await reviewCandidates(supabase, section.id)).map((c) => ({
    id: `${c.session_id}|${encodeURIComponent(c.error_key)}`,
    short: c.short,
    label: c.label,
    count: c.count,
    date: new Date(c.session_date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "America/New_York" }),
  }));

  // A preparation that failed in the last 24 h: its choices are restored in the form.
  const { data: lastPrep } = await supabase
    .from("sessions")
    .select("status, created_at, unit_id, slide_from, slide_to, voice_note, settings")
    .eq("section_id", section.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  type Snap = { minutes?: number; item_count?: number; short_items?: number; language?: string; difficulty?: string; document_ids?: string[]; review?: { count: number; targets: { session_id: string; error_key: string }[] } | null };
  const snap = (lastPrep?.settings ?? {}) as Snap;
  const draft: QuizDraft | null =
    lastPrep?.status === "failed" && Date.parse(lastPrep.created_at) > nowMs - 24 * 3_600_000
      ? {
          unitId: lastPrep.unit_id,
          from: lastPrep.slide_from,
          to: lastPrep.slide_to,
          note: lastPrep.voice_note ?? "",
          documentIds: snap.document_ids ?? [],
          minutes: snap.minutes ?? section.quiz_minutes,
          items: snap.item_count ?? section.quiz_items,
          short: snap.short_items ?? section.short_items,
          language: snap.language ?? section.language,
          difficulty: (snap.difficulty ?? section.difficulty) as QuizDraft["difficulty"],
          reviewCount: snap.review?.count ?? 0,
          reviewIds: (snap.review?.targets ?? []).map((t) => `${t.session_id}|${encodeURIComponent(t.error_key)}`),
        }
      : null;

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

      {lastClosed && (
        <BriefCard
          sessionId={lastClosed.id}
          brief={lastClosed.brief as Brief | null}
          writing={Boolean(briefWanted) || Boolean(lastClosed.brief_claimed_at && !lastClosed.brief)}
          toSee={lastToSee}
          title={`Prochain cours avec ${section.name}`}
          quizLink={{
            href: `/enseignant/sessions/${lastClosed.id}`,
            label: `quiz du ${new Date(lastClosed.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "America/New_York" })}`,
          }}
        />
      )}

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

      {(toSee.length > 0 || notDone.length > 0 || (badExercises ?? []).length > 0) && (
        <Card title="À suivre">
          <div className="flex flex-col gap-5 text-sm">
            {toSee.length > 0 && (
              <div>
                <h3 className="font-medium text-red-800">À revoir avec vous ({toSee.length})</h3>
                <p className="text-xs text-neutral-500">Deux vérifications échouées après l&apos;exercice obligatoire.</p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {toSee.map((f) => (
                    <li key={f.id} className="flex items-baseline justify-between gap-4">
                      <span>
                        {f.href ? (
                          <Link href={f.href} className="font-medium underline-offset-2 hover:underline">
                            {f.name}
                          </Link>
                        ) : (
                          <span className="font-medium">{f.name}</span>
                        )}
                        {f.persistent && <span className="text-neutral-600"> · {f.persistent}</span>}
                      </span>
                      <form action={resolveFlag.bind(null, f.id, section.id)} className="shrink-0">
                        <Button variant="link" type="submit">Vu avec l&apos;élève</Button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {notDone.length > 0 && (
              <div>
                <h3 className="font-medium">Exercice obligatoire pas fait ({notDone.length})</h3>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {notDone.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-baseline gap-x-2">
                      {a.href ? (
                        <Link href={a.href} className="font-medium underline-offset-2 hover:underline">
                          {a.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{a.name}</span>
                      )}
                      <span className="text-neutral-600">{a.started ? "commencé, pas fini" : "pas commencé"}</span>
                      {a.late ? (
                        <span className="rounded bg-red-50 px-1.5 text-xs text-red-800">en retard</span>
                      ) : (
                        a.due && <span className="text-xs text-neutral-500">pour {dueFmt(a.due)}</span>
                      )}
                      {a.quiz && <span className="text-xs text-neutral-400">quiz du {a.quiz}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(badExercises ?? []).length > 0 && (
              <div>
                <h3 className="font-medium">Exercices signalés par le vérificateur</h3>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {(badExercises ?? []).map((f) => (
                    <li key={f.id} className="flex items-baseline justify-between gap-4">
                      {f.session_id ? (
                        <Link href={`/enseignant/sessions/${f.session_id}`} className="hover:underline">
                          {f.note}
                        </Link>
                      ) : (
                        <span>{f.note}</span>
                      )}
                      <form action={resolveFlag.bind(null, f.id, section.id)} className="shrink-0">
                        <Button variant="link" type="submit">Traité</Button>
                      </form>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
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
            reviewOptions={reviewOpts}
            draft={draft}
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
              <li key={q.id} className="flex items-center gap-4">
                <Link href={`/enseignant/sessions/${q.id}`} className="flex flex-1 items-center justify-between gap-4 py-2 hover:text-neutral-600">
                  <span>
                    {new Date(q.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "America/New_York" })} ·{" "}
                    {q.unit?.title} · diapos {q.slide_from}–{q.slide_to}
                  </span>
                  <span className={q.status === "failed" ? "text-red-700" : "text-neutral-500"}>{STATUS_LABELS[q.status]}</span>
                </Link>
                <span className="min-w-16 shrink-0 text-right">
                  {q.status !== "open" && <RemoveQuizButton sessionId={q.id} sectionId={section.id} withResults={q.status === "closed"} />}
                </span>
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
                <th className="py-2 font-medium">Derniers quiz</th>
                <th className="py-2 font-medium">Code personnel</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {students.map((s) => (
                <tr key={s.id}>
                  <td className="py-2">
                    <Link
                      href={`/enseignant/classes/${section.id}/eleves/${s.id}`}
                      className="underline decoration-neutral-300 underline-offset-2 hover:decoration-neutral-900"
                      title="Parcours de l'élève"
                    >
                      {s.first_name} {s.last_initial && `${s.last_initial}.`}
                    </Link>
                  </td>
                  <td className="py-2">
                    <Trend h={history.get(s.id)} />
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
        ) : null}
        {students.length > 0 && (
          <p className="mt-3 text-xs text-neutral-500">Cliquez sur un nom pour voir le parcours de l&apos;élève : tous ses quiz, ses exercices et ses erreurs.</p>
        )}
        {students.length > 0 ? null : (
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

/** Request time, kept out of the component body (lint: impure call in render). */
function nowTime() {
  return Date.now();
}

/** Last 5 scores, the latest one, and errors still there after a review question. */
function Trend({ h }: { h: StudentHistory | undefined }) {
  const last = (h?.quizzes ?? []).slice(-5);
  const taken = last.filter((q) => q.pct !== null);
  if (!taken.length) return <span className="text-xs text-neutral-400">—</span>;
  const persistent = (h?.errors ?? []).filter((e) => e.status === "persistent").length;
  return (
    <span className="flex items-center gap-2 text-xs text-neutral-600">
      {last.length > 1 && <Sparkline values={last.map((q) => q.pct)} width={70} height={20} />}
      <span>{Math.round(taken.at(-1)!.pct ?? 0)} %</span>
      {persistent > 0 && (
        <span className="rounded bg-red-50 px-1.5 text-red-800" title="Erreur toujours là après une question de révision">
          {persistent} erreur{persistent > 1 ? "s" : ""} persistante{persistent > 1 ? "s" : ""}
        </span>
      )}
    </span>
  );
}

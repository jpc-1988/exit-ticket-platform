import Link from "next/link";
import { setTeacherLanguage } from "@/app/enseignant/actions";
import { LanguageSwitch } from "@/components/language-switch";
import { signalText, StatusBadge } from "@/components/support-panel";
import { Section } from "@/components/ui";
import { localeOf } from "@/lib/i18n/teacher";
import { supportOverview, toFollow } from "@/lib/support";
import { requireSpecialist } from "@/lib/teacher";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await requireSpecialist();
  return { title: `${t.specialist.title} · Exit Ticket` };
}

/**
 * The learning specialist's home: students to look at (simple rules computed
 * in code, plus teachers' referrals), then every class shared with her.
 */
export default async function SpecialistHome() {
  const { supabase, user, t, lang, name } = await requireSpecialist();
  const sp = t.specialist;
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "America/New_York" });

  const { data: shares } = await supabase.from("section_shares").select("section_id").eq("specialist_id", user.id);
  const sectionIds = (shares ?? []).map((s) => s.section_id);
  const [{ data: sections }, rows] = await Promise.all([
    sectionIds.length
      ? supabase.from("sections").select("id, name, course:courses(name, teacher_id)").in("id", sectionIds).order("name")
      : Promise.resolve({ data: [] as { id: string; name: string; course: { name: string; teacher_id: string } | null }[] }),
    supportOverview(supabase, sectionIds, requestTime(), lang),
  ]);
  const teacherIds = [...new Set((sections ?? []).flatMap((s) => (s.course ? [s.course.teacher_id] : [])))];
  const { data: teachers } = teacherIds.length ? await supabase.from("teachers").select("id, display_name").in("id", teacherIds) : { data: [] };
  const teacherName = (id: string | undefined) => teachers?.find((x) => x.id === id)?.display_name ?? "";
  const follow = toFollow(rows);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{t.home.hello(name)}</h1>
          <LanguageSwitch action={setTeacherLanguage} lang={lang} label={t.home.language} />
        </div>
        <p className="mt-3 max-w-2xl text-sm text-neutral-600">{sp.intro}</p>
      </div>

      <Section title={sp.title}>
        {!sectionIds.length ? (
          <p className="text-sm text-neutral-600">{sp.noClass}</p>
        ) : follow.length ? (
          <ul className="flex flex-col divide-y divide-neutral-200">
            {follow.map((r) => {
              const shown = (r.fresh.length ? r.fresh : r.signals).slice(0, 3);
              return (
                <li key={r.student.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="sm:w-48 sm:shrink-0">
                    <Link href={`/specialiste/eleves/${r.student.id}`} className="font-medium text-blue-700 underline underline-offset-2 hover:text-blue-900">
                      {r.student.name}
                    </Link>
                    <p className="text-[13px] text-neutral-500">{r.student.section_name}</p>
                  </div>
                  <ul className="flex-1 text-sm text-neutral-800">
                    {shown.map((s, i) => (
                      <li key={i}>
                        {signalText(s, t)} <span className="text-[13px] text-neutral-500">{day(s.date)}</span>
                      </li>
                    ))}
                    {!shown.length && <li className="text-neutral-500">{sp.noNewSignal}</li>}
                  </ul>
                  <div className="sm:w-32 sm:text-right">
                    {/* Never looked at yet: "to look at". */}
                    <StatusBadge status={r.status ?? "new"} t={t} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">{sp.none}</p>
        )}
      </Section>

      {sections && sections.length > 0 && (
        <Section title={sp.classes}>
          <div className="flex flex-col gap-2">
            {sections.map((s) => {
              const students = rows.filter((r) => r.student.section_id === s.id).sort((a, b) => a.student.name.localeCompare(b.student.name));
              return (
                <details key={s.id} className="group bg-wash px-4 py-3">
                  <summary className="cursor-pointer text-sm">
                    <span className="font-medium">{s.name}</span>{" "}
                    <span className="text-neutral-600">{sp.classLine(s.course?.name ?? "", teacherName(s.course?.teacher_id), students.length)}</span>
                  </summary>
                  <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                    {students.map((r) => (
                      <li key={r.student.id} className="flex items-center justify-between gap-2">
                        <Link href={`/specialiste/eleves/${r.student.id}`} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
                          {r.student.name}
                        </Link>
                        {r.status && <StatusBadge status={r.status} t={t} />}
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        </Section>
      )}
    </div>
  );
}

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

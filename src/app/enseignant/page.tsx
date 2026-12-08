import Link from "next/link";
import { Button, Card, Field } from "@/components/ui";
import { TEACHER_LANGUAGE_NAMES, TEACHER_LANGUAGES } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { headers } from "next/headers";
import { monthlyBudget } from "@/lib/ai/budget";
import { localeOf } from "@/lib/i18n/teacher";
import { createCourse, createInvite, deleteInvite, setTeacherLanguage } from "./actions";

export async function generateMetadata() {
  const { t } = await requireTeacher();
  return { title: `${t.home.title} · Exit Ticket` };
}

export default async function TeacherHome() {
  const { supabase, user, t, lang } = await requireTeacher();
  const [{ data: teacher }, { data: courses }, { data: invites }, { data: team }, budget] = await Promise.all([
    supabase.from("teachers").select("display_name").eq("id", user.id).single(),
    supabase
      .from("courses")
      .select("id, name, grade_level, units(count), sections(count)")
      .order("created_at"),
    supabase.from("invites").select("code, role, note, created_at, expires_at, used_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("teacher_specialists").select("specialist:teachers!teacher_specialists_specialist_id_fkey(id, display_name)").eq("teacher_id", user.id),
    monthlyBudget(supabase, user.id),
  ]);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? ""}`;
  const money = (n: number) => n.toLocaleString(localeOf(lang), { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "America/New_York" });
  const pending = (invites ?? []).filter((i) => !i.used_at && Date.parse(i.expires_at) > requestTime());
  const specialists = (team ?? []).flatMap((x) => (x.specialist ? [x.specialist] : []));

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

      <Card title={t.team.title}>
        <div className="flex flex-col gap-5 text-sm">
          <div>
            <p className="font-medium">{t.team.specialists}</p>
            {specialists.length ? (
              <ul className="mt-1 text-neutral-700">
                {specialists.map((sp) => (
                  <li key={sp.id}>{sp.display_name || t.team.unnamed}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-neutral-600">{t.team.noSpecialist}</p>
            )}
            {specialists.length > 0 && <p className="mt-1 text-xs text-neutral-500">{t.team.shareHint}</p>}
          </div>

          {pending.length > 0 && (
            <div>
              <p className="font-medium">{t.team.pending}</p>
              <ul className="mt-1">
                {pending.map((i) => (
                  <li key={i.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-neutral-200 py-2 first:border-t-0">
                    <span>
                      <span className="font-medium tracking-wider tabular-nums">{i.code}</span>{" "}
                      <span className="text-neutral-600">
                        {i.role === "specialist" ? t.team.roleSpecialist : t.team.roleTeacher}
                        {i.note && `, ${i.note}`}, {t.team.until(day(i.expires_at))}
                      </span>
                      <span className="block text-xs break-all text-neutral-500 select-all">
                        {origin}/connexion?invite={i.code}
                      </span>
                    </span>
                    <form action={deleteInvite.bind(null, i.code)}>
                      <Button variant="link" type="submit">
                        {t.common.delete}
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <form action={createInvite} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex flex-col gap-1 font-medium text-neutral-800">
              {t.team.inviteWho}
              <select name="role" className="rounded-lg border border-neutral-300 bg-white px-3 py-2 font-normal">
                <option value="specialist">{t.team.roleSpecialist}</option>
                <option value="teacher">{t.team.roleTeacher}</option>
              </select>
            </label>
            <div className="flex-1">
              <Field label={t.team.note} name="note" placeholder={t.team.notePlaceholder} maxLength={120} />
            </div>
            <Button type="submit">{t.team.create}</Button>
          </form>
          <p className="text-xs text-neutral-500">{t.team.inviteHint}</p>
        </div>
      </Card>

      <p className="text-sm text-neutral-600">
        {t.team.budget(money(budget.spent), money(budget.limit))}
      </p>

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

/** Request time, kept out of the component body. */
function requestTime() {
  return Date.now();
}

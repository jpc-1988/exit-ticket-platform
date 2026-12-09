import { addSupportNote, deleteSupportNote, setAccommodations, setSupportStatus } from "@/app/support-actions";
import { Button, Section, TAG_CLASS, TAG_TONE } from "@/components/ui";
import { localeOf, type TeacherDict } from "@/lib/i18n/teacher";
import { SUPPORT_ACTIONS, type Signal, type SupportFile, type SupportStatus } from "@/lib/support";

export const STATUS_TONE: Record<SupportStatus, string> = {
  new: TAG_TONE.amber,
  seen: TAG_TONE.neutral,
  following: TAG_TONE.blue,
  closed: TAG_TONE.green,
};
const STATUSES: SupportStatus[] = ["new", "seen", "following", "closed"];
const EXTRA = [0, 25, 50, 100] as const;

export function StatusBadge({ status, t }: { status: SupportStatus | null; t: TeacherDict }) {
  if (!status) return <span className={`${TAG_CLASS} ${TAG_TONE.neutral}`}>{t.support.noStatus}</span>;
  return <span className={`${TAG_CLASS} ${STATUS_TONE[status]}`}>{t.support.statuses[status]}</span>;
}

export function signalText(s: Signal, t: TeacherDict) {
  const g = t.support.signal;
  switch (s.kind) {
    case "failed_twice":
      return g.failedTwice;
    case "persistent":
      return g.persistent(s.detail ?? "");
    case "low_streak":
      return g.lowStreak(s.detail ?? "");
    case "not_done":
      return g.notDone(Number(s.detail ?? 0));
    case "referral":
      return g.referral;
  }
}

/**
 * Follow-up of one student, shared by the class teacher and the learning
 * specialist: status (set by the specialist), accommodations, notes and the
 * teacher's referral. Never sent to the AI.
 */
export function SupportPanel({ studentId, file, role, t, lang }: { studentId: string; file: SupportFile; role: "teacher" | "specialist"; t: TeacherDict; lang: string }) {
  const s = t.support;
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short", timeZone: "America/New_York" });
  const canRefer = role === "teacher" && file.specialistFollows;

  return (
    <Section title={role === "specialist" ? s.titleSpecialist : s.title}>
      <div className="flex flex-col gap-6 text-sm">
        <div>
          <p className="font-medium">{s.status}</p>
          {role === "specialist" ? (
            <div className="mt-2 flex flex-wrap border-2 border-ink sm:inline-flex">
              {STATUSES.map((st) => {
                const on = file.status?.status === st;
                return (
                  <form key={st} action={setSupportStatus.bind(null, studentId, st)}>
                    <button
                      type="submit"
                      aria-pressed={on}
                      className={`px-3 py-1.5 ${on ? "bg-ink font-semibold text-white" : "text-ink hover:bg-wash"}`}
                    >
                      {s.statuses[st]}
                    </button>
                  </form>
                );
              })}
            </div>
          ) : (
            <p className="mt-1">
              <StatusBadge status={file.status?.status ?? null} t={t} />
            </p>
          )}
          {file.status && <p className="mt-1 text-[13px] text-neutral-500">{s.statusBy(file.status.by, day(file.status.updated_at))}</p>}
          {role === "teacher" && !file.specialistFollows && <p className="mt-1 text-[13px] text-neutral-500">{s.notShared}</p>}
        </div>

        {/* React resets a form after its action to the values of the first render; the key
            remounts it with the saved values instead. */}
        <form
          key={`${file.accommodations.extra_time_pct}-${file.accommodations.read_aloud}`}
          action={setAccommodations.bind(null, studentId)}
          className="flex flex-col gap-3"
        >
          <p className="font-medium">{s.accommodations}</p>
          <label className="flex flex-wrap items-center gap-2 text-neutral-800">
            {s.extraTime}
            <select name="extra_time_pct" defaultValue={file.accommodations.extra_time_pct} className="border-2 border-neutral-300 bg-white px-2 py-1">
              {EXTRA.map((x) => (
                <option key={x} value={x}>
                  {x ? `+${x} %` : s.none}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 text-neutral-800">
            <input type="checkbox" name="read_aloud" defaultChecked={file.accommodations.read_aloud} className="mt-0.5 h-4 w-4 accent-blue-700" />
            <span>{s.readAloud}</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="secondary">
              {t.common.save}
            </Button>
            <span className="text-[13px] text-neutral-500">{s.accommodationsHint}</span>
          </div>
        </form>

        <div className="flex flex-col gap-3">
          <p className="font-medium">{s.notes}</p>
          <form className="flex flex-col gap-2">
            <label className="sr-only" htmlFor={`note-${studentId}`}>
              {s.addNote}
            </label>
            <textarea
              id={`note-${studentId}`}
              name="body"
              rows={3}
              maxLength={2000}
              placeholder={canRefer ? s.referPlaceholder : s.notePlaceholder}
              className="w-full border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-700 focus:ring-1 focus:ring-blue-700"
            />
            <label className="flex flex-wrap items-center gap-2 text-neutral-800">
              {s.actionLabel}
              <select name="action" defaultValue="" className="border-2 border-neutral-300 bg-white px-2 py-1">
                <option value="">{s.noAction}</option>
                {SUPPORT_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {s.actions[a]}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-3">
              {canRefer && <Button formAction={addSupportNote.bind(null, studentId, "referral")}>{s.refer}</Button>}
              <Button variant={canRefer ? "secondary" : "primary"} formAction={addSupportNote.bind(null, studentId, "note")}>
                {s.addNote}
              </Button>
            </div>
          </form>
          {file.notes.length ? (
            <ul className="flex flex-col divide-y divide-neutral-200">
              {file.notes.map((n) => (
                <li key={n.id} className="py-2.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-neutral-500">
                    {n.kind === "referral" && <span className={`${TAG_CLASS} ${TAG_TONE.amber}`}>{s.referralLabel}</span>}
                    {n.kind === "action" && n.action && <span className={`${TAG_CLASS} ${TAG_TONE.blue}`}>{s.actions[n.action]}</span>}
                    <span>
                      {n.author}, {day(n.created_at)}
                    </span>
                    {n.mine && (
                      <form action={deleteSupportNote.bind(null, n.id)} className="ml-auto">
                        <button type="submit" className="text-neutral-500 underline underline-offset-2 hover:text-neutral-800">
                          {t.common.delete}
                        </button>
                      </form>
                    )}
                  </div>
                  {!(n.kind === "action" && n.action && n.body === s.actions[n.action]) && <p className="mt-1 whitespace-pre-line text-neutral-800">{n.body}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-neutral-600">{s.noNotes}</p>
          )}
        </div>

        <p className="text-[13px] text-neutral-500">{s.privacy}</p>
      </div>
    </Section>
  );
}

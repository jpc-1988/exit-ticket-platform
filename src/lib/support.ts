import type { SupabaseClient } from "@supabase/supabase-js";
import { classHistory, type StudentHistory } from "@/lib/review";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;

/*
 * Students the learning specialist should look at, from clear rules computed
 * in code (never by a model), plus the teacher's own referrals. Read through
 * RLS: the teacher sees their classes, the specialist the classes shared with her.
 */

export type SignalKind = "failed_twice" | "persistent" | "low_streak" | "not_done" | "referral";
export type Signal = { kind: SignalKind; date: string; detail: string | null };
export type SupportStatus = "new" | "seen" | "following" | "closed";

/** What was done for a student (a support note of kind "action"). Mirrored in the table's check. */
export const SUPPORT_ACTIONS = ["reteach", "small_group", "tutoring", "family", "other"] as const;
export type SupportAction = (typeof SUPPORT_ACTIONS)[number];

export type SupportRow = {
  student: { id: string; name: string; section_id: string; section_name: string };
  signals: Signal[];
  /** Signals since the case was closed (all of them if it never was). */
  fresh: Signal[];
  status: SupportStatus | null;
  statusAt: string | null;
  lastNote: { body: string; created_at: string } | null;
  history: StudentHistory | undefined;
};

/** Below this score three quizzes in a row is a signal. */
const LOW_SCORE = 50;
const LOW_STREAK = 3;
/** Mandatory practice left undone past its due date, this many times. */
const NOT_DONE_MIN = 2;

export async function supportOverview(db: Client, sectionIds: string[], nowMs: number, lang: string): Promise<SupportRow[]> {
  if (!sectionIds.length) return [];
  const { data: sections } = await db.from("sections").select("id, name, students(id, first_name, last_initial, active)").in("id", sectionIds);
  const students = (sections ?? []).flatMap((s) => s.students.filter((st) => st.active).map((st) => ({ ...st, section_id: s.id, section_name: s.name })));
  const ids = students.map((s) => s.id);
  if (!ids.length) return [];

  const [histories, { data: flags }, { data: late }, { data: notes }, { data: statuses }] = await Promise.all([
    Promise.all((sections ?? []).map((s) => classHistory(db, s.id, nowMs, lang))),
    db.from("flags").select("student_id, created_at, details").eq("kind", "recheck_failed").in("student_id", ids),
    db
      .from("assignments")
      .select("student_id, due_at, set:exercise_sets!inner(mandatory)")
      .eq("set.mandatory", true)
      .eq("optional", false)
      .neq("status", "completed")
      .lt("due_at", new Date(nowMs).toISOString())
      .lte("release_at", new Date(nowMs).toISOString())
      .in("student_id", ids),
    db.from("support_notes").select("student_id, kind, body, created_at").in("student_id", ids).order("created_at", { ascending: false }),
    db.from("support_status").select("student_id, status, updated_at").in("student_id", ids),
  ]);
  const history = new Map<string, StudentHistory>();
  for (const h of histories) for (const [id, v] of h) history.set(id, v);

  return students.map((st) => {
    const h = history.get(st.id);
    const signals: Signal[] = [];
    for (const f of (flags ?? []).filter((x) => x.student_id === st.id)) {
      signals.push({ kind: "failed_twice", date: f.created_at, detail: (f.details as { persistent?: string } | null)?.persistent ?? null });
    }
    for (const e of (h?.errors ?? []).filter((x) => x.status === "persistent")) {
      signals.push({ kind: "persistent", date: e.settledOn ?? e.date, detail: e.short });
    }
    const taken = (h?.quizzes ?? []).filter((q) => q.pct !== null);
    const lastThree = taken.slice(-LOW_STREAK);
    if (lastThree.length === LOW_STREAK && lastThree.every((q) => (q.pct ?? 100) < LOW_SCORE)) {
      signals.push({ kind: "low_streak", date: lastThree.at(-1)!.date, detail: lastThree.map((q) => `${Math.round(q.pct ?? 0)} %`).join(", ") });
    }
    const undone = (late ?? []).filter((a) => a.student_id === st.id);
    if (undone.length >= NOT_DONE_MIN) {
      const last = undone.map((a) => a.due_at ?? "").sort().at(-1)!;
      signals.push({ kind: "not_done", date: last, detail: String(undone.length) });
    }
    const mine = (notes ?? []).filter((n) => n.student_id === st.id);
    for (const n of mine.filter((x) => x.kind === "referral")) signals.push({ kind: "referral", date: n.created_at, detail: n.body });
    signals.sort((a, b) => b.date.localeCompare(a.date));

    const s = (statuses ?? []).find((x) => x.student_id === st.id);
    const status = (s?.status as SupportStatus | undefined) ?? null;
    const fresh = status === "closed" ? signals.filter((x) => x.date > s!.updated_at) : signals;
    return {
      student: { id: st.id, name: `${st.first_name}${st.last_initial ? ` ${st.last_initial}.` : ""}`, section_id: st.section_id, section_name: st.section_name },
      signals,
      fresh,
      status,
      statusAt: s?.updated_at ?? null,
      lastNote: mine[0] ? { body: mine[0].body, created_at: mine[0].created_at } : null,
      history: h,
    };
  });
}

/** Students to show: a fresh signal, or a case still open. Most urgent first. */
export function toFollow(rows: SupportRow[]) {
  const rank: Record<string, number> = { new: 0, none: 1, seen: 2, following: 3, closed: 4 };
  return rows
    .filter((r) => r.fresh.length > 0 || (r.status !== null && r.status !== "closed"))
    .sort((a, b) => rank[a.status ?? "none"] - rank[b.status ?? "none"] || (b.fresh[0]?.date ?? "").localeCompare(a.fresh[0]?.date ?? ""));
}

export type SupportFile = {
  status: { status: SupportStatus; updated_at: string; by: string } | null;
  notes: { id: string; kind: "note" | "referral" | "action"; action: SupportAction | null; body: string; created_at: string; author: string; mine: boolean }[];
  accommodations: { extra_time_pct: number; read_aloud: boolean };
  /** Whether a learning specialist follows the student's class. */
  specialistFollows: boolean;
};

/** Status, notes and accommodations of one student, read through RLS. */
export async function loadSupport(db: Client, studentId: string, sectionId: string, me: string): Promise<SupportFile> {
  const [{ data: status }, { data: notes }, { data: acc }, { data: shares }] = await Promise.all([
    db.from("support_status").select("status, updated_at, updated_by").eq("student_id", studentId).maybeSingle(),
    db.from("support_notes").select("id, kind, action, body, created_at, author_id").eq("student_id", studentId).order("created_at", { ascending: false }),
    db.from("accommodations").select("extra_time_pct, read_aloud").eq("student_id", studentId).maybeSingle(),
    db.from("section_shares").select("specialist_id").eq("section_id", sectionId),
  ]);
  const ids = [...new Set([status?.updated_by, ...(notes ?? []).map((n) => n.author_id)].filter((x): x is string => Boolean(x)))];
  const { data: people } = ids.length ? await db.from("teachers").select("id, display_name").in("id", ids) : { data: [] };
  const who = (id: string | null | undefined) => people?.find((p) => p.id === id)?.display_name || "—";
  return {
    status: status ? { status: status.status as SupportStatus, updated_at: status.updated_at, by: who(status.updated_by) } : null,
    notes: (notes ?? []).map((n) => ({ id: n.id, kind: n.kind as "note" | "referral" | "action", action: (n.action as SupportAction | null) ?? null, body: n.body, created_at: n.created_at, author: who(n.author_id), mine: n.author_id === me })),
    accommodations: { extra_time_pct: acc?.extra_time_pct ?? 0, read_aloud: acc?.read_aloud ?? false },
    specialistFollows: (shares ?? []).length > 0,
  };
}

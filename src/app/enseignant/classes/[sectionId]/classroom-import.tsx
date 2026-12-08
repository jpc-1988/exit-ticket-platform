"use client";

import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { teacherDict } from "@/lib/i18n/teacher";

const API = "https://classroom.googleapis.com/v1";

type Course = { id: string; name: string; section?: string };
type Status = { tone: "info" | "success" | "error"; text: string } | null;

async function get<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`classroom-${res.status}`);
  return res.json() as Promise<T>;
}

async function allPages<T>(token: string, url: string, key: string): Promise<T[]> {
  const out: T[] = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    const body = await get<Record<string, unknown>>(token, `${url}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
    out.push(...((body[key] as T[] | undefined) ?? []));
    pageToken = typeof body.nextPageToken === "string" ? body.nextPageToken : "";
    if (!pageToken) break;
  }
  return out;
}

/** "Prénom N" key, as the roster import stores it. */
const keyOf = (first: string, initial: string) => `${first.toLocaleLowerCase("fr")}|${initial.toLocaleLowerCase("fr")}`;

/**
 * Google Classroom roster → the "one student per line" box. Runs in the
 * browser: names go from Google to this page, no email is requested
 * (no classroom.profile.emails scope), and the server only receives the list
 * the teacher submits. The access token is kept in memory for this import only.
 */
export function ClassroomImport({
  clientId,
  lang,
  existing,
  onFill,
}: {
  clientId: string;
  lang: string;
  /** Students already in the class: [first name, last initial]. */
  existing: [string, string][];
  onFill: (text: string) => void;
}) {
  const t = teacherDict(lang).roster.classroom;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [session, setSession] = useState<{ token: string; courses: Course[] } | null>(null);
  const [courseId, setCourseId] = useState("");

  async function connect() {
    setBusy(true);
    setStatus({ tone: "info", text: t.loading });
    try {
      const { googleAccessToken, GoogleCancelled } = await import("@/lib/google/browser");
      const { SCOPES_CLASSROOM } = await import("@/lib/google/config");
      let token: string;
      try {
        token = await googleAccessToken(clientId, SCOPES_CLASSROOM);
      } catch (e) {
        if (e instanceof GoogleCancelled) return setStatus({ tone: "info", text: t.cancelled });
        throw e;
      }
      const courses = await allPages<Course>(
        token,
        `${API}/courses?teacherId=me&courseStates=ACTIVE&pageSize=100&fields=courses(id,name,section),nextPageToken`,
        "courses",
      );
      if (!courses.length) return setStatus({ tone: "info", text: t.none });
      setSession({ token, courses });
      setStatus(null);
    } catch (e) {
      console.error(e);
      setStatus({ tone: "error", text: t.failed });
    } finally {
      setBusy(false);
    }
  }

  async function fill() {
    if (!session || !courseId) return;
    setBusy(true);
    try {
      type Student = { profile?: { name?: { givenName?: string; familyName?: string } } };
      const students = await allPages<Student>(
        session.token,
        `${API}/courses/${encodeURIComponent(courseId)}/students?pageSize=100&fields=students(profile(name(givenName,familyName))),nextPageToken`,
        "students",
      );
      const known = new Set(existing.map(([f, i]) => keyOf(f, i)));
      const lines: string[] = [];
      let skipped = 0;
      for (const s of students) {
        const first = (s.profile?.name?.givenName ?? "").trim().split(/\s+/)[0] ?? "";
        const initial = (s.profile?.name?.familyName ?? "").trim().charAt(0).toLocaleUpperCase("fr");
        if (!first) continue;
        const key = keyOf(first, initial);
        if (known.has(key)) {
          skipped++;
          continue;
        }
        known.add(key);
        lines.push(initial ? `${first} ${initial}` : first);
      }
      lines.sort((a, b) => a.localeCompare(b, lang));
      if (!lines.length && !skipped) return setStatus({ tone: "info", text: t.empty });
      onFill(lines.join("\n"));
      setStatus({ tone: "success", text: t.filled(lines.length, skipped) });
    } catch (e) {
      console.error(e);
      setStatus({ tone: "error", text: t.failed });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-neutral-50 p-3">
      {!session ? (
        <div>
          <Button type="button" variant="secondary" onClick={connect} disabled={busy}>
            {t.button}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-neutral-800">
            {t.choose}
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 font-normal"
            >
              <option value="">{t.pick}</option>
              {session.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.section ? `${c.name} (${c.section})` : c.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" variant="secondary" onClick={fill} disabled={busy || !courseId}>
            {t.fill}
          </Button>
        </div>
      )}
      <p className="text-xs text-neutral-500">{t.privacy}</p>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
    </div>
  );
}

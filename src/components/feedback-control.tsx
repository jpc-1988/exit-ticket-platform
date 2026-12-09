"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveFeedback } from "@/app/enseignant/feedback-actions";
import { COMMENT_MAX, REASONS_BY_KIND, type CurrentFeedback, type FeedbackKind, type Reason } from "@/lib/feedback";
import { teacherDict } from "@/lib/i18n/teacher";

/**
 * « Bon » / « Problème » next to a piece of AI output. "Good" is one click;
 * "Problem" opens the reasons (at least one) and an optional comment.
 * Clicking the current verdict again opens it for change or removal.
 */
export function FeedbackControl({
  sessionId,
  kind,
  targetId,
  current,
  lang,
}: {
  sessionId: string;
  kind: FeedbackKind;
  targetId: string;
  current?: CurrentFeedback;
  lang: string;
}) {
  const all = teacherDict(lang);
  const t = all.feedback;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Reason[]>(current?.verdict === "wrong" ? current.reasons : []);
  const [comment, setComment] = useState(current?.comment ?? "");

  async function send(verdict: "good" | "wrong" | null) {
    setBusy(true);
    setError(null);
    const res = await saveFeedback(sessionId, kind, targetId, verdict, reasons, comment).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setOpen(false);
    router.refresh();
  }

  const pill = (active: boolean, tone: "good" | "wrong") =>
    `rounded-full px-2.5 py-0.5 text-xs font-medium transition disabled:opacity-50 ${
      active
        ? tone === "good"
          ? "bg-green-100 text-green-900"
          : "bg-amber-100 text-amber-900"
        : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900"
    }`;

  return (
    <div className="print:hidden">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          title={t.goodTitle}
          aria-pressed={current?.verdict === "good"}
          disabled={busy}
          className={pill(current?.verdict === "good", "good")}
          onClick={() => (current?.verdict === "good" ? send(null) : send("good"))}
        >
          {t.good}
        </button>
        <button
          type="button"
          title={t.wrongTitle}
          aria-pressed={current?.verdict === "wrong"}
          aria-expanded={open}
          disabled={busy}
          className={pill(current?.verdict === "wrong", "wrong")}
          onClick={() => {
            // Start from the saved verdict, not from what was typed before a later change.
            if (!open) {
              setReasons(current?.verdict === "wrong" ? current.reasons : []);
              setComment(current?.verdict === "wrong" ? current.comment : "");
            }
            setOpen((o) => !o);
          }}
        >
          {t.wrong}
        </button>
        {current?.verdict === "wrong" && !open && (
          <span className="text-xs text-neutral-500">
            {current.reasons.map((r) => t.reasons[r]).join(", ")}
            {current.comment && ` · ${current.comment}`}
          </span>
        )}
      </div>
      {open && (
        <div className="mt-2 flex max-w-xl flex-col gap-2 rounded-xl bg-paper p-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {REASONS_BY_KIND[kind].map((r) => (
              <label key={r} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="accent-blue-700"
                  checked={reasons.includes(r)}
                  onChange={(e) => setReasons((rs) => (e.target.checked ? [...rs, r] : rs.filter((x) => x !== r)))}
                />
                {t.reasons[r]}
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-xs text-neutral-600">
            {t.comment}
            <textarea
              rows={2}
              maxLength={COMMENT_MAX}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-sm text-neutral-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || !reasons.length}
              onClick={() => send("wrong")}
              className="rounded-xl bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {t.save}
            </button>
            <button type="button" className="text-sm text-blue-800 underline underline-offset-2" onClick={() => setOpen(false)}>
              {t.cancel}
            </button>
            {current?.verdict === "wrong" && (
              <button type="button" disabled={busy} className="text-sm text-neutral-600 underline underline-offset-2" onClick={() => send(null)}>
                {t.clear}
              </button>
            )}
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

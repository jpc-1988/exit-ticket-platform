"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Notice } from "@/components/ui";
import { FeedbackControl } from "@/components/feedback-control";
import { feedbackKey, type CurrentFeedback } from "@/lib/feedback";
import { teacherDict, type TeacherDict } from "@/lib/i18n/teacher";
import type { Proposal } from "@/lib/ai/quiz-edit";
import {
  applyProposal,
  askForChanges,
  deleteItem,
  moveItem,
  regenerateOne,
  saveItem,
  verifyItems,
  type EditResult,
} from "./edit-actions";

type Objective = { key: string; label: string };
type Misconception = { option: number; misconception: string; error_key?: string };
type Rubric = { expected: string; full_credit: string; partial_credit: string };

export type EditorItem = {
  id: string;
  position: number;
  objective_key: string;
  type: "mcq" | "short";
  prompt: string;
  options: string[];
  correct_option: number | null;
  misconceptions: Misconception[];
  rubric: Rubric | null;
  explanation: string;
  source_slides: number[];
  is_spaced_review: boolean;
  checker_passed: boolean | null;
  checker_note: string | null;
  excluded?: boolean;
  teacher_written?: boolean;
};

type Draft = Omit<EditorItem, "id" | "position" | "checker_passed" | "checker_note">;

const input = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm";

export function QuizEditor({
  sessionId,
  objectives,
  items,
  editable,
  feedback,
  lang,
}: {
  sessionId: string;
  objectives: Objective[];
  items: EditorItem[];
  editable: boolean;
  /** The teacher's verdicts on AI-written questions; no controls when absent. */
  feedback?: Record<string, CurrentFeedback>;
  lang: string;
}) {
  const all = teacherDict(lang);
  const t = all.editor;
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const unverified = items.filter((i) => i.checker_passed === null).length;

  async function run(label: string, fn: () => Promise<EditResult>, after?: () => void) {
    setBusy(label);
    setNotice(null);
    const res = await fn().catch(() => ({ ok: false as const, error: t.connectionReload }));
    setBusy(null);
    if (!res.ok) setNotice({ tone: "error", text: res.error });
    else {
      if (res.message) setNotice({ tone: "success", text: res.message });
      after?.();
      router.refresh();
    }
  }

  async function propose() {
    setBusy("propose");
    setNotice(null);
    setProposal(null);
    const res = await askForChanges(sessionId, instruction).catch(() => ({ ok: false as const, error: all.common.connectionLost }));
    setBusy(null);
    if (res.ok) setProposal(res.proposal);
    else setNotice({ tone: "error", text: res.error });
  }

  return (
    <div className="flex flex-col gap-5">
      {editable && (
        <div className="rounded-lg bg-neutral-50 p-4">
          <label className="text-sm font-medium" htmlFor="ai-instruction">
            {t.askAi}
          </label>
          <textarea
            id="ai-instruction"
            className={`${input} mt-2`}
            rows={2}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={t.askPlaceholder}
          />
          <div className="mt-2 flex items-center gap-3">
            <Button variant="secondary" onClick={propose} disabled={!!busy || !instruction.trim()}>
              {busy === "propose" ? t.thinking : t.propose}
            </Button>
            <span className="text-xs text-neutral-500">{t.nothingChanged}</span>
          </div>
          {proposal && (
            <div className="mt-4 rounded-lg border border-blue-200 bg-white p-4">
              <p className="text-sm font-medium">{t.proposal(proposal.summary)}</p>
              <ul className="mt-3 flex flex-col gap-3 text-sm">
                {proposal.changes.map((c, i) => (
                  <li key={i} className="rounded border border-neutral-200 p-3">
                    <p className="text-sm font-medium text-neutral-600">
                      {c.action === "add" ? t.newQuestion : c.action === "remove" ? t.removeQ(c.position ?? 0) : t.replaceQ(c.position ?? 0)}
                    </p>
                    {c.item && <ItemView t={all} item={{ ...c.item, options: c.item.options ?? [], correct_option: c.item.correct_option ?? null, misconceptions: c.item.misconceptions ?? [], rubric: c.item.rubric ?? null }} />}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-3">
                <Button
                  onClick={() => run("apply", () => applyProposal(sessionId, proposal), () => { setProposal(null); setInstruction(""); })}
                  disabled={!!busy}
                >
                  {busy === "apply" ? t.applying : t.accept}
                </Button>
                <Button variant="secondary" onClick={() => setProposal(null)} disabled={!!busy}>
                  {t.refuse}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

      {editable && unverified > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {t.unverified(unverified)}
          <Button variant="secondary" onClick={() => run("verify", () => verifyItems(sessionId))} disabled={!!busy}>
            {busy === "verify" ? t.verifying : t.verify}
          </Button>
        </div>
      )}

      <ol className="flex flex-col gap-4">
        {items.map((it, k) => (
          <li key={it.id} className={`rounded-lg border p-4 ${it.excluded ? "border-amber-200 bg-amber-50/50" : "border-neutral-200"}`}>
            {editing === it.id ? (
              <ItemForm
                t={all}
                objectives={objectives}
                initial={it}
                busy={busy === "save"}
                onCancel={() => setEditing(null)}
                onSave={(draft) => run("save", () => saveItem(sessionId, it.id, draft), () => setEditing(null))}
              />
            ) : (
              <>
                <Badges item={it} t={all} />
                <ItemView item={it} position={it.position} t={all} />
                {feedback && !it.teacher_written && (
                  <div className="mt-3">
                    <FeedbackControl sessionId={sessionId} kind="item" targetId={it.id} current={feedback[feedbackKey("item", it.id)]} lang={lang} />
                  </div>
                )}
                {editable && (
                  <ItemActions
                    t={all}
                    busy={busy}
                    first={k === 0}
                    last={k === items.length - 1}
                    onEdit={() => setEditing(it.id)}
                    onRegenerate={(why) => run(`regen-${it.id}`, () => regenerateOne(sessionId, it.id, why))}
                    regenerating={busy === `regen-${it.id}`}
                    onMove={(d) => run("move", () => moveItem(sessionId, it.id, d))}
                    onDelete={() => run("delete", () => deleteItem(sessionId, it.id))}
                  />
                )}
              </>
            )}
          </li>
        ))}
      </ol>

      {editable &&
        (editing === "new" ? (
          <div className="rounded-lg border border-neutral-300 p-4">
            <ItemForm
              t={all}
              objectives={objectives}
              busy={busy === "save"}
              onCancel={() => setEditing(null)}
              onSave={(draft) => run("save", () => saveItem(sessionId, null, draft), () => setEditing(null))}
            />
          </div>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setEditing("new")} disabled={!!busy}>
              {t.addQuestion}
            </Button>
          </div>
        ))}
    </div>
  );
}

function Badges({ item, t: all }: { item: EditorItem; t: TeacherDict }) {
  const t = all.editor;
  return (
    <div className="mb-2 flex flex-wrap gap-2 text-xs">
      <span className="rounded bg-neutral-100 px-2 py-0.5 tabular-nums tracking-wide">{item.objective_key}</span>
      <span className="rounded bg-neutral-100 px-2 py-0.5">{item.type === "mcq" ? t.mcq : t.short}</span>
      {item.is_spaced_review && <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-800">{t.reviewBadge}</span>}
      {item.source_slides.length > 0 && <span className="rounded bg-neutral-100 px-2 py-0.5">{all.common.slideList(item.source_slides)}</span>}
      {item.checker_passed === null && <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800">{t.notChecked}</span>}
      {item.checker_passed === false && (
        <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800">{t.flaggedBadge(item.checker_note)}</span>
      )}
    </div>
  );
}

function ItemView({
  item,
  position,
  t: all,
}: {
  item: Pick<EditorItem, "type" | "prompt" | "options" | "correct_option" | "misconceptions" | "rubric" | "explanation">;
  position?: number;
  t: TeacherDict;
}) {
  const t = all.editor;
  return (
    <div>
      <p className="font-medium">
        {position ? `${position}. ` : ""}
        {item.prompt}
      </p>
      {item.type === "mcq" && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {item.options.map((o, i) => {
            const correct = i === item.correct_option;
            const m = item.misconceptions.find((x) => x.option === i);
            return (
              <li key={i} className={correct ? "font-medium text-green-800" : "text-neutral-800"}>
                {correct ? "✓ " : "○ "}
                {o}
                {!correct && m && <span className="block pl-5 text-xs text-neutral-500">→ {m.misconception}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {item.type === "short" && item.rubric && (
        <div className="mt-2 space-y-1 text-sm text-neutral-700">
          <p><span className="font-medium">{t.expected} </span>{item.rubric.expected}</p>
          <p><span className="font-medium">{t.full} </span>{item.rubric.full_credit}</p>
          <p><span className="font-medium">{t.partial} </span>{item.rubric.partial_credit}</p>
        </div>
      )}
      {item.explanation && (
        <p className="mt-3 border-t border-neutral-100 pt-2 text-sm text-neutral-600">
          <span className="font-medium">{t.explanationLabel} </span>
          {item.explanation}
        </p>
      )}
    </div>
  );
}

function ItemActions({
  busy,
  first,
  last,
  onEdit,
  onRegenerate,
  regenerating,
  onMove,
  onDelete,
  t: all,
}: {
  t: TeacherDict;
  busy: string | null;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onRegenerate: (why?: string) => void;
  regenerating: boolean;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
}) {
  const t = all.editor;
  const [why, setWhy] = useState("");
  const [asking, setAsking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-neutral-100 pt-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Button variant="link" onClick={onEdit} disabled={!!busy}>{t.edit}</Button>
        <Button variant="link" onClick={() => setAsking((a) => !a)} disabled={!!busy}>
          {regenerating ? t.regenerating : t.regenerate}
        </Button>
        <Button variant="link" onClick={() => onMove(-1)} disabled={!!busy || first} aria-label={t.up}>↑</Button>
        <Button variant="link" onClick={() => onMove(1)} disabled={!!busy || last} aria-label={t.down}>↓</Button>
        {confirmDelete ? (
          <span className="flex items-center gap-2">
            <Button variant="link" className="!text-red-700" onClick={onDelete} disabled={!!busy}>{t.confirmDelete}</Button>
            <Button variant="link" onClick={() => setConfirmDelete(false)}>{all.common.cancel}</Button>
          </span>
        ) : (
          <Button variant="link" onClick={() => setConfirmDelete(true)} disabled={!!busy}>{all.common.delete}</Button>
        )}
      </div>
      {asking && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className={input}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
            placeholder={t.regenPlaceholder}
          />
          <Button
            variant="secondary"
            disabled={!!busy}
            onClick={() => {
              onRegenerate(why);
              setAsking(false);
              setWhy("");
            }}
          >
            {t.regenerate}
          </Button>
        </div>
      )}
    </div>
  );
}

function ItemForm({
  objectives,
  initial,
  busy,
  onSave,
  onCancel,
  t: all,
}: {
  t: TeacherDict;
  objectives: Objective[];
  initial?: EditorItem;
  busy: boolean;
  onSave: (d: Draft) => void;
  onCancel: () => void;
}) {
  const t = all.editor;
  const [d, setD] = useState<Draft>(() => ({
    objective_key: initial?.objective_key ?? objectives[0]?.key ?? "o1",
    type: initial?.type ?? "mcq",
    prompt: initial?.prompt ?? "",
    options: initial?.options?.length === 4 ? [...initial.options] : ["", "", "", ""],
    correct_option: initial?.correct_option ?? 0,
    misconceptions: initial?.misconceptions ?? [],
    rubric: initial?.rubric ?? { expected: "", full_credit: "", partial_credit: "" },
    explanation: initial?.explanation ?? "",
    source_slides: initial?.source_slides ?? [],
    is_spaced_review: initial?.is_spaced_review ?? false,
  }));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const misconceptionFor = (i: number) => d.misconceptions.find((m) => m.option === i)?.misconception ?? "";
  const setMisconception = (i: number, text: string) =>
    set("misconceptions", [
      ...d.misconceptions.filter((m) => m.option !== i),
      ...(text ? [{ option: i, misconception: text, error_key: d.misconceptions.find((m) => m.option === i)?.error_key ?? "" }] : []),
    ]);

  return (
    <form
      className="flex flex-col gap-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 font-medium">
          {t.objective}
          <select className={input} value={d.objective_key} onChange={(e) => set("objective_key", e.target.value)}>
            {objectives.map((o) => (
              <option key={o.key} value={o.key}>
                {o.key}: {o.label.slice(0, 60)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {t.type}
          <select className={input} value={d.type} onChange={(e) => set("type", e.target.value as Draft["type"])}>
            <option value="mcq">{t.mcq}</option>
            <option value="short">{t.short}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-medium">
          {t.slidesField}
          <input
            className={input}
            value={d.source_slides.join(", ")}
            onChange={(e) => set("source_slides", e.target.value.split(/[^0-9]+/).filter(Boolean).map(Number))}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1 font-medium">
        {t.question}
        <textarea className={input} rows={2} value={d.prompt} onChange={(e) => set("prompt", e.target.value)} required />
      </label>

      {d.type === "mcq" ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-medium">{t.answers}</legend>
          {d.options.map((o, i) => (
            <div key={i} className="flex flex-col gap-1 rounded-lg border border-neutral-200 p-2">
              <div className="flex items-center gap-2">
                <input type="radio" name="correct" checked={d.correct_option === i} onChange={() => set("correct_option", i)} aria-label={t.answerCorrect(i + 1)} />
                <input
                  className={input}
                  value={o}
                  onChange={(e) => set("options", d.options.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={t.answer(i + 1)}
                  required
                />
              </div>
              {d.correct_option !== i && (
                <input
                  className={`${input} text-xs`}
                  value={misconceptionFor(i)}
                  onChange={(e) => setMisconception(i, e.target.value)}
                  placeholder={t.misconceptionPlaceholder}
                />
              )}
            </div>
          ))}
        </fieldset>
      ) : (
        <div className="grid gap-3">
          {(["expected", "full_credit", "partial_credit"] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1 font-medium">
              {k === "expected" ? t.expectedField : k === "full_credit" ? t.fullField : t.partialField}
              <textarea
                className={input}
                rows={2}
                value={d.rubric?.[k] ?? ""}
                onChange={(e) => set("rubric", { ...(d.rubric ?? { expected: "", full_credit: "", partial_credit: "" }), [k]: e.target.value })}
                required={k === "expected"}
              />
            </label>
          ))}
        </div>
      )}

      <label className="flex flex-col gap-1 font-medium">
        {t.explanationField}
        <textarea className={input} rows={2} value={d.explanation} onChange={(e) => set("explanation", e.target.value)} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={d.is_spaced_review} onChange={(e) => set("is_spaced_review", e.target.checked)} />
        {t.reviewField}
      </label>
      <div className="flex gap-3">
        <Button type="submit" disabled={busy}>{busy ? t.saving : all.common.save}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>{all.common.cancel}</Button>
      </div>
      <p className="text-xs text-neutral-500">{t.afterSave}</p>
    </form>
  );
}

"use client";

import { useRef, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import type { Understanding } from "@/lib/ai/understanding";
import { teacherDict, type TeacherDict } from "@/lib/i18n/teacher";
import { describeRange } from "./actions";

const MAX_RANGE = 25;
const BATCH = 12; // ≈ 25–30 s per batch

type Batch = {
  from: number;
  to: number;
  status: "pending" | "running" | "done" | "error";
  result?: Understanding;
  hasPdf?: boolean;
  costUsd?: number;
  error?: string;
};

export function UnderstandingCheck({ unitId, slideCount, lang }: { unitId: string; slideCount: number; lang: string }) {
  const all = teacherDict(lang);
  const t = all.understanding;
  const [batches, setBatches] = useState<Batch[]>([]);
  const [running, setRunning] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const stopRef = useRef(false);

  async function run(ranges: { from: number; to: number }[]) {
    stopRef.current = false;
    setRunning(true);
    setFormError(null);
    setBatches(ranges.map((r) => ({ ...r, status: "pending" })));
    for (let i = 0; i < ranges.length; i++) {
      if (stopRef.current) break;
      setBatches((bs) => bs.map((b, j) => (j === i ? { ...b, status: "running" } : b)));
      const res = await describeRange(unitId, ranges[i].from, ranges[i].to).catch((e: unknown) => ({
        ok: false as const,
        error: networkError(e, all),
      }));
      setBatches((bs) =>
        bs.map((b, j) =>
          j !== i
            ? b
            : res.ok
              ? { ...b, status: "done", result: res.result, hasPdf: res.hasPdf, costUsd: res.costUsd }
              : { ...b, status: "error", error: res.error },
        ),
      );
    }
    setRunning(false);
  }

  function runRange(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const from = Number(formData.get("from"));
    const to = Number(formData.get("to"));
    if (!from || !to || to < from || to > slideCount) return setFormError(all.upload.badRange);
    if (to - from + 1 > MAX_RANGE) return setFormError(t.maxRange(MAX_RANGE));
    run([{ from, to }]);
  }

  function runWholeUnit() {
    const ranges = [];
    for (let from = 1; from <= slideCount; from += BATCH) ranges.push({ from, to: Math.min(from + BATCH - 1, slideCount) });
    run(ranges);
  }

  const done = batches.filter((b) => b.status === "done");
  const totalCost = done.reduce((s, b) => s + (b.costUsd ?? 0), 0);
  const batchCount = Math.ceil(slideCount / BATCH);

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={runRange} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-28">
          <Field label={all.quizForm.fromSlide} name="from" type="number" min={1} max={slideCount} defaultValue={1} required />
        </div>
        <div className="sm:w-28">
          <Field label={all.quizForm.toSlide} name="to" type="number" min={1} max={slideCount} defaultValue={Math.min(5, slideCount)} required />
        </div>
        <Button type="submit" variant="secondary" disabled={running}>
          {running ? t.reading : t.see}
        </Button>
        <Button type="button" variant="secondary" disabled={running} onClick={runWholeUnit}>
          {t.wholeUnit(batchCount)}
        </Button>
        {running && (
          <Button type="button" variant="link" onClick={() => (stopRef.current = true)}>
            {t.stop}
          </Button>
        )}
      </form>
      <p className="-mt-2 text-xs text-neutral-500">
        {t.help(MAX_RANGE, BATCH)}
      </p>

      {formError && <Notice tone="error">{formError}</Notice>}

      {batches.length > 1 && (
        <p className="text-sm text-neutral-600">
          {t.progress(done.length, batches.length, running, totalCost.toFixed(3))}
        </p>
      )}

      {batches.some((b) => b.status === "done" && b.result) && (
        <div className="rounded-lg bg-neutral-50 p-4 text-sm">
          <p className="font-medium">{t.objectives}</p>
          {done.map((b) => (
            <div key={b.from} className="mt-2">
              {batches.length > 1 && <p className="text-xs text-neutral-500">{t.slides(b.from, b.to)}</p>}
              <ul className="list-disc pl-5 text-neutral-700">
                {b.result!.lesson_objectives.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {batches.map((b) => (
        <section key={b.from} className="flex flex-col gap-3">
          {batches.length > 1 && (
            <p className="text-sm font-medium text-neutral-600">
              {t.slides(b.from, b.to)}
              {b.status === "running" && `, ${t.readingShort}`}
              {b.status === "pending" && `, ${t.waiting}`}
            </p>
          )}
          {batches.length === 1 && b.status === "running" && (
            <Notice tone="info">
              {t.readingRange(b.from, b.to, Math.round(10 + (b.to - b.from + 1) * 2))}
            </Notice>
          )}
          {b.status === "error" && <Notice tone="error">{b.error}</Notice>}
          {b.status === "done" && !b.hasPdf && (
            <Notice tone="error">{t.noPdf}</Notice>
          )}
          {b.result && (
            <ol className="flex flex-col gap-3">
              {b.result.slides.map((s) => (
                <li key={s.number} className="rounded-lg border border-neutral-200 p-4 text-sm">
                  <p className="font-medium">{t.slide(s.number)}</p>
                  <p className="mt-1 text-neutral-800">{s.summary}</p>
                  {s.visuals && (
                    <p className="mt-2 text-neutral-700">
                      <span className="font-medium">{t.images} </span>
                      {s.visuals}
                    </p>
                  )}
                  {s.key_ideas.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-neutral-600">
                      {s.key_ideas.map((k) => (
                        <li key={k}>{k}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}

      {batches.length === 1 && done.length === 1 && (
        <p className="text-xs text-neutral-500">{t.cost(totalCost.toFixed(3))}</p>
      )}
    </div>
  );
}

/** Errors thrown before the server answered: network, timeout, stale page after a deploy. */
function networkError(e: unknown, all: TeacherDict) {
  const msg = e instanceof Error ? e.message : "";
  if (/Server Action|action.*not found/i.test(msg)) return all.understanding.stalePage;
  if (/fetch|network|Load failed/i.test(msg)) return all.understanding.network;
  return msg || all.common.failed;
}

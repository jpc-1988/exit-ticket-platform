"use client";

import { startTransition, useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { LANGUAGES } from "@/lib/i18n/languages";
import { DocumentUploader } from "../../unites/[unitId]/uploader";
import { DIFFICULTIES, estimatedMinutes, type ClassSettings } from "./class-settings-form";
import { teacherDict } from "@/lib/i18n/teacher";
import { prepareQuiz, type PrepareState } from "./quiz-actions";

/** Choices of a preparation that failed, restored so the teacher does not re-enter them. */
export type QuizDraft = {
  unitId: string;
  from: number;
  to: number;
  note: string;
  documentIds: string[];
  minutes: number;
  items: number;
  short: number;
  language: string;
  difficulty: ClassSettings["difficulty"];
  reviewCount: number;
  reviewIds: string[];
  /** Question bank choices (absent in drafts from before the bank: both on). */
  bankReuse?: boolean;
  bankCrossClass?: boolean;
};

export type ReviewOption = { id: string; short: string; label: string; count: number; date: string; retested?: { right: number; total: number } | null };

type Unit = { id: string; title: string; slideCount: number; documents: { id: string; title: string; kind: string }[] };


const selectClass = "border-2 border-neutral-300 bg-white px-3 py-2 text-base font-normal";

export function PrepareQuizForm({
  sectionId,
  teacherId,
  units,
  defaultUnitId,
  defaultFrom,
  classSettings,
  reviewOptions,
  draft,
  lang,
}: {
  lang: string;
  reviewOptions: ReviewOption[];
  draft?: QuizDraft | null;
  sectionId: string;
  teacherId: string;
  units: Unit[];
  defaultUnitId: string;
  defaultFrom: number;
  classSettings: ClassSettings;
}) {
  const all = teacherDict(lang);
  const t = all.quizForm;
  const KIND_LABELS = all.documents.kinds as Record<string, string>;
  const difficulties = DIFFICULTIES.map((d) => ({ value: d, ...all.settings.difficulties[d] }));
  const [state, action, pending] = useActionState<PrepareState, FormData>(prepareQuiz.bind(null, sectionId), {});
  const d = draft && units.some((u) => u.id === draft.unitId) ? draft : null;
  const [unitId, setUnitId] = useState(d?.unitId ?? defaultUnitId);
  const [docIds, setDocIds] = useState<string[]>(d?.documentIds ?? []);
  const [minutes, setMinutes] = useState(d?.minutes ?? classSettings.quizMinutes);
  const [items, setItems] = useState(d?.items ?? classSettings.quizItems);
  const [short, setShort] = useState(d?.short ?? classSettings.shortItems);
  const [language, setLanguage] = useState(d?.language ?? classSettings.language);
  const [difficulty, setDifficulty] = useState(d?.difficulty ?? classSettings.difficulty);
  const draftTicked = (d?.reviewIds ?? []).filter((id) => reviewOptions.some((o) => o.id === id));
  const [reviewOn, setReviewOn] = useState(draftTicked.length > 0 && (d?.reviewCount ?? 0) > 0);
  const [reviewCount, setReviewCount] = useState(d?.reviewCount || 2);
  // One question per error: no more errors ticked than questions asked (most frequent pre-ticked).
  const [ticked, setTicked] = useState<string[]>(() => (draftTicked.length ? draftTicked : (reviewOptions.some((o) => !o.retested) ? reviewOptions.filter((o) => !o.retested) : reviewOptions).slice(0, 2).map((o) => o.id)));
  const reviewN = reviewOn ? Math.min(reviewCount, ticked.length) : 0;
  const [bankReuse, setBankReuse] = useState(d?.bankReuse ?? true);
  const [bankCrossClass, setBankCrossClass] = useState(d?.bankCrossClass ?? true);
  const maxReused = Math.floor(items / 2);
  const unit = units.find((u) => u.id === unitId) ?? units[0];
  const from = Math.min(d && d.unitId === unitId ? d.from : defaultFrom, unit.slideCount);
  const to = Math.min(d && d.unitId === unitId ? d.to : from + 5, unit.slideCount);
  // Review questions are added to today's: they need their own time.
  const need = estimatedMinutes(items + reviewN, short);
  const changed =
    minutes !== classSettings.quizMinutes ||
    items !== classSettings.quizItems ||
    short !== classSettings.shortItems ||
    language !== classSettings.language ||
    difficulty !== classSettings.difficulty;

  function toggleDoc(id: string, on: boolean) {
    setDocIds((ids) => (on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id)));
  }

  return (
    <form
      // Submit without React's automatic form reset: after a failed generation
      // the teacher keeps the range, note, documents and options.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="flex flex-col gap-4"
    >
      {d && (
        <Notice tone="info">{t.draftRestored}</Notice>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        {t.unit}
        <select
          name="unitId"
          value={unitId}
          onChange={(e) => {
            setUnitId(e.target.value);
            setDocIds([]);
          }}
          className={selectClass}
        >
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.title} ({all.common.slides(u.slideCount)})
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-4 sm:w-72">
        <Field key={`f-${unitId}`} label={t.fromSlide} name="from" type="number" min={1} max={unit.slideCount} defaultValue={from} required />
        <Field
          key={`t-${unitId}`}
          label={t.toSlide}
          name="to"
          type="number"
          min={1}
          max={unit.slideCount}
          defaultValue={to}
          required
        />
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        {t.note}
        <textarea
          name="note"
          rows={2}
          defaultValue={d?.note ?? ""}
          maxLength={2000}
          placeholder={t.notePlaceholder}
          className="border-2 border-neutral-300 bg-white px-3 py-2 text-base font-normal"
        />
      </label>

      <details className="bg-wash p-4">
        <summary className="cursor-pointer text-sm font-medium">
          {t.documents}
          <span className="ml-2 font-normal text-neutral-500">
            {docIds.length ? t.documentsSelected(docIds.length) : t.documentsNone}
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          {unit.documents.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm">
              {unit.documents.map((d) => (
                <li key={d.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="documentIds"
                      value={d.id}
                      checked={docIds.includes(d.id)}
                      onChange={(e) => toggleDoc(d.id, e.target.checked)}
                    />
                    <span>{d.title}</span>
                    <span className="text-[13px] text-neutral-500">{KIND_LABELS[d.kind] ?? KIND_LABELS.other}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-600">{t.noDocument}</p>
          )}
          <div className="border-t border-neutral-200 pt-3">
            <p className="mb-2 text-[13px] text-neutral-500">
              {t.newDocumentHint}
            </p>
            <DocumentUploader
              key={unitId}
              unitId={unit.id}
              teacherId={teacherId}
              label={t.uploadDocument}
              lang={lang}
              onUploaded={(id) => toggleDoc(id, true)}
              kinds={[
                { value: "reading", label: KIND_LABELS.reading },
                { value: "worksheet", label: KIND_LABELS.worksheet },
                { value: "rubric", label: KIND_LABELS.rubric },
                { value: "other", label: KIND_LABELS.other },
              ]}
            />
          </div>
        </div>
      </details>

      <details className="bg-wash p-4" open={changed}>
        <summary className="cursor-pointer text-sm font-medium">
          {t.options}
          <span className="ml-2 font-normal text-neutral-500">
            {t.optionsSummary(changed, LANGUAGES.find((l) => l.code === language)?.name ?? language, minutes, items, short, all.settings.difficulties[difficulty].label)}
          </span>
        </summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
            {t.quizLanguage}
            <select name="language" value={language} onChange={(e) => setLanguage(e.target.value)} className={selectClass}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
            {all.settings.difficulty}
            <select
              name="difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as ClassSettings["difficulty"])}
              className={selectClass}
            >
              {difficulties.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label} : {d.hint}
                </option>
              ))}
            </select>
          </label>
          <Field label={all.settings.minutes} name="minutes" type="number" min={1} max={30} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} required />
          <Field label={all.settings.items} name="itemCount" type="number" min={3} max={20} value={items} onChange={(e) => setItems(Number(e.target.value))} required />
          <Field label={all.settings.shortItems} name="shortItems" type="number" min={0} max={Math.min(5, items)} value={short} onChange={(e) => setShort(Number(e.target.value))} required />
        </div>
        {need > minutes && !reviewN && (
          <div className="mt-3">
            <Notice tone="info">
              {t.needsMoreTime(items, short, Math.ceil(need), minutes)}
            </Notice>
          </div>
        )}
      </details>

      {reviewOptions.length > 0 && (
        <details className="bg-wash p-4" open={reviewOn}>
          <summary className="cursor-pointer text-sm font-medium">
            {t.review}
            <span className="ml-2 font-normal text-neutral-500">
              {reviewN ? t.reviewSummary(reviewN, ticked.length) : t.reviewOff}
            </span>
          </summary>
          <div className="mt-3 flex flex-col gap-3 text-sm">
            <p className="text-neutral-600">
              {t.reviewIntro}
            </p>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={reviewOn} onChange={(e) => setReviewOn(e.target.checked)} />
              {t.reviewAdd}
            </label>
            {reviewOn && (
              <>
                <label className="flex items-center gap-2">
                  {all.settings.items}
                  <select
                    value={reviewCount}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setReviewCount(n);
                      setTicked((t) => {
                        const kept = t.slice(0, n);
                        for (const o of reviewOptions) if (kept.length < n && !kept.includes(o.id)) kept.push(o.id);
                        return kept;
                      });
                    }}
                    className={selectClass}
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <ul className="flex flex-col gap-1">
                  {reviewOptions.map((o) => (
                    <li key={o.id}>
                      <label className="flex items-start gap-2" title={o.label}>
                        <input
                          type="checkbox"
                          name="review"
                          value={o.id}
                          className="mt-1"
                          checked={ticked.includes(o.id)}
                          disabled={!ticked.includes(o.id) && ticked.length >= reviewCount}
                          onChange={(e) => setTicked((t) => (e.target.checked ? [...t, o.id] : t.filter((x) => x !== o.id)))}
                        />
                        <span>
                          {o.short} <span className="text-neutral-500">{t.reviewOptionMeta(o.count, o.date)}{o.retested ? `, ${t.reviewRetested(o.retested.right, o.retested.total)}` : ""}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="text-[13px] text-neutral-500">{t.reviewOnePerError}</p>
                {!ticked.length && <p className="text-amber-800">{t.reviewTickOne}</p>}
              </>
            )}
            <input type="hidden" name="reviewCount" value={reviewN} />
          </div>
        </details>
      )}

      <details className="bg-wash p-4">
        <summary className="cursor-pointer text-sm font-medium">
          {all.bank.formTitle}
          <span className="ml-2 font-normal text-neutral-500">{bankReuse && maxReused > 0 ? all.bank.formOn(maxReused) : all.bank.formOff}</span>
        </summary>
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <label className="flex items-start gap-2 font-medium">
            <input type="checkbox" name="bankReuse" className="mt-1" checked={bankReuse} onChange={(e) => setBankReuse(e.target.checked)} />
            {all.bank.formReuse}
          </label>
          <label className="flex items-start gap-2 pl-6">
            <input
              type="checkbox"
              name="bankCrossClass"
              className="mt-1"
              checked={bankCrossClass}
              disabled={!bankReuse}
              onChange={(e) => setBankCrossClass(e.target.checked)}
            />
            {all.bank.formCrossClass}
          </label>
          <p className="text-[13px] text-neutral-500">{all.bank.formHelp}</p>
        </div>
      </details>

      {reviewN > 0 && need > minutes && (
        <Notice tone="info">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {t.reviewNeedsTime(reviewN, Math.ceil(need), minutes)}
            </span>
            <button type="button" className="underline" onClick={() => setMinutes(Math.ceil(need))}>
              {t.setMinutes(Math.ceil(need))}
            </button>
          </span>
        </Notice>
      )}

      {state.error && <Notice tone="error">{state.error}</Notice>}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? t.preparing : t.prepare}
        </Button>
      </div>
    </form>
  );
}

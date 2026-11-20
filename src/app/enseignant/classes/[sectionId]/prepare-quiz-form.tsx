"use client";

import { startTransition, useActionState, useState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { LANGUAGES } from "@/lib/i18n/languages";
import { DocumentUploader } from "../../unites/[unitId]/uploader";
import { DIFFICULTIES, estimatedMinutes, type ClassSettings } from "./class-settings-form";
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
};

export type ReviewOption = { id: string; short: string; label: string; count: number; date: string };

type Unit = { id: string; title: string; slideCount: number; documents: { id: string; title: string; kind: string }[] };

const KIND_LABELS: Record<string, string> = {
  reading: "Lecture / source",
  worksheet: "Exemple d'exercice",
  rubric: "Grille",
  transcript: "Transcription",
  other: "Document",
};

const selectClass = "rounded-md border border-neutral-300 bg-white px-3 py-2 text-base font-normal";

export function PrepareQuizForm({
  sectionId,
  teacherId,
  units,
  defaultUnitId,
  defaultFrom,
  classSettings,
  reviewOptions,
  draft,
}: {
  reviewOptions: ReviewOption[];
  draft?: QuizDraft | null;
  sectionId: string;
  teacherId: string;
  units: Unit[];
  defaultUnitId: string;
  defaultFrom: number;
  classSettings: ClassSettings;
}) {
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
  const [ticked, setTicked] = useState<string[]>(() => (draftTicked.length ? draftTicked : reviewOptions.slice(0, 2).map((o) => o.id)));
  const reviewN = reviewOn ? Math.min(reviewCount, ticked.length) : 0;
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
        <Notice tone="info">La dernière préparation a échoué : ses réglages sont repris ci-dessous. Relancez simplement « Préparer le quiz ».</Notice>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        Unité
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
              {u.title} ({u.slideCount} diapositives)
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-4 sm:w-72">
        <Field key={`f-${unitId}`} label="De la diapo" name="from" type="number" min={1} max={unit.slideCount} defaultValue={from} required />
        <Field
          key={`t-${unitId}`}
          label="À la diapo"
          name="to"
          type="number"
          min={1}
          max={unit.slideCount}
          defaultValue={to}
          required
        />
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
        Note sur la séance (facultatif)
        <textarea
          name="note"
          rows={2}
          defaultValue={d?.note ?? ""}
          maxLength={2000}
          placeholder="ex. On n'a pas fini la 14, le débat sur la 12 a pris du temps."
          className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-base font-normal"
        />
      </label>

      <details className="rounded-md border border-neutral-200 p-4">
        <summary className="cursor-pointer text-sm font-medium">
          Documents pour ce quiz
          <span className="ml-2 font-normal text-neutral-500">
            {docIds.length ? `${docIds.length} sélectionné${docIds.length > 1 ? "s" : ""}` : "aucun : diapositives seules"}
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
                    <span className="text-xs text-neutral-500">{KIND_LABELS[d.kind] ?? "Document"}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-600">Aucun document déposé dans cette unité.</p>
          )}
          <div className="border-t border-neutral-100 pt-3">
            <p className="mb-2 text-xs text-neutral-500">
              Nouveau document : il est ajouté à l&apos;unité (réutilisable) et coché pour ce quiz.
            </p>
            <DocumentUploader
              key={unitId}
              unitId={unit.id}
              teacherId={teacherId}
              label="Déposer un document"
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

      <details className="rounded-md border border-neutral-200 p-4" open={changed}>
        <summary className="cursor-pointer text-sm font-medium">
          Options de ce quiz
          <span className="ml-2 font-normal text-neutral-500">
            {changed ? "modifiées pour ce quiz" : "réglages de la classe"} · {LANGUAGES.find((l) => l.code === language)?.name} · {minutes} min ·{" "}
            {items} questions dont {short} ouverte{short > 1 ? "s" : ""} · {DIFFICULTIES.find((d) => d.value === difficulty)?.label}
          </span>
        </summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
            Langue du quiz
            <select name="language" value={language} onChange={(e) => setLanguage(e.target.value)} className={selectClass}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-neutral-800">
            Difficulté
            <select
              name="difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as ClassSettings["difficulty"])}
              className={selectClass}
            >
              {DIFFICULTIES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label} : {d.hint}
                </option>
              ))}
            </select>
          </label>
          <Field label="Durée (minutes)" name="minutes" type="number" min={1} max={30} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} required />
          <Field label="Nombre de questions" name="itemCount" type="number" min={3} max={20} value={items} onChange={(e) => setItems(Number(e.target.value))} required />
          <Field label="Dont questions ouvertes" name="shortItems" type="number" min={0} max={Math.min(5, items)} value={short} onChange={(e) => setShort(Number(e.target.value))} required />
        </div>
        {need > minutes && !reviewN && (
          <div className="mt-3">
            <Notice tone="info">
              {items} questions dont {short} ouverte{short > 1 ? "s" : ""} demandent environ {Math.ceil(need)} minutes pour {minutes} prévue
              {minutes > 1 ? "s" : ""}.
            </Notice>
          </div>
        )}
      </details>

      {reviewOptions.length > 0 && (
        <details className="rounded-md border border-neutral-200 p-4" open={reviewOn}>
          <summary className="cursor-pointer text-sm font-medium">
            Révision ciblée
            <span className="ml-2 font-normal text-neutral-500">
              {reviewN ? `${reviewN} question${reviewN > 1 ? "s" : ""} en plus, sur ${ticked.length} erreur${ticked.length > 1 ? "s" : ""}` : "non"}
            </span>
          </summary>
          <div className="mt-3 flex flex-col gap-3 text-sm">
            <p className="text-neutral-600">
              Des questions nouvelles qui vérifient si les erreurs fréquentes des derniers quiz sont corrigées. Elles s&apos;ajoutent
              aux questions du jour et ne comptent pas dans le niveau de l&apos;élève.
            </p>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={reviewOn} onChange={(e) => setReviewOn(e.target.checked)} />
              Ajouter des questions de révision
            </label>
            {reviewOn && (
              <>
                <label className="flex items-center gap-2">
                  Nombre de questions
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
                          {o.short} <span className="text-neutral-500">· {o.count} élève{o.count > 1 ? "s" : ""} · quiz du {o.date}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-neutral-500">Une question par erreur cochée : décochez-en une pour en choisir une autre.</p>
                {!ticked.length && <p className="text-amber-800">Cochez au moins une erreur.</p>}
              </>
            )}
            <input type="hidden" name="reviewCount" value={reviewN} />
          </div>
        </details>
      )}

      {reviewN > 0 && need > minutes && (
        <Notice tone="info">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Avec {reviewN} question{reviewN > 1 ? "s" : ""} de révision, le quiz demande environ {Math.ceil(need)} min ({minutes} prévue
              {minutes > 1 ? "s" : ""}).
            </span>
            <button type="button" className="underline" onClick={() => setMinutes(Math.ceil(need))}>
              Passer à {Math.ceil(need)} min
            </button>
          </span>
        </Notice>
      )}

      {state.error && <Notice tone="error">{state.error}</Notice>}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Préparation du quiz…" : "Préparer le quiz"}
        </Button>
        {pending && <span className="text-sm text-neutral-500">1 à 2 minutes : rédaction, vérification, corrections.</span>}
      </div>
    </form>
  );
}

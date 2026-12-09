import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card } from "@/components/ui";
import { meaningfulText, previewLine } from "@/lib/materials/text";
import type { TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { deleteMaterial, saveSlideTranscript } from "./actions";
import { UnderstandingCheck } from "./understanding-check";
import { googleConfig } from "@/lib/google/config";
import { DeckUploader, DocumentUploader, GoogleSlidesImport } from "./uploader";

// Reading a 100-page deck (10 chunks) can take a while.
export const maxDuration = 300;


export default async function UnitPage({ params }: { params: Promise<{ unitId: string }> }) {
  const { unitId } = await params;
  const { supabase, user, t: all, lang } = await requireTeacher();
  const t = all.unit;
  const KIND_LABELS = { slides: t.deck, ...all.documents.kinds } as Record<string, string>;

  const { data: unit } = await supabase
    .from("units")
    .select(
      "id, title, course:courses(id, name), materials(id, kind, title, metadata, created_at), slides(id, number, text, notes, video_urls, video_transcript)",
    )
    .eq("id", unitId)
    .maybeSingle();
  if (!unit || !unit.course) notFound();

  const decks = unit.materials.filter((m) => m.kind === "slides");
  const documents = unit.materials
    .filter((m) => m.kind !== "slides")
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const slides = [...unit.slides].sort((a, b) => a.number - b.number);
  const hasPdf = decks.some((d) => fmt(d.metadata) === "pdf");
  const hasPptx = decks.some((d) => fmt(d.metadata) === "pptx");
  const videoSlides = slides.filter((s) => s.video_urls.length > 0);
  const missingTranscripts = videoSlides.filter((s) => !s.video_transcript).length;
  const google = googleConfig();
  const titles: Record<string, string> = Object.assign(
    {},
    ...decks.map((d) => (d.metadata as { video_titles?: Record<string, string> } | null)?.video_titles ?? {}),
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: all.nav.myLevels },
            { href: `/enseignant/cours/${unit.course.id}`, label: unit.course.name },
            { label: unit.title },
          ]}
        />
        <h1 className="text-2xl font-semibold">{unit.title}</h1>
      </div>

      <Card title={t.deckTitle}>
        <p className="mb-4 text-sm text-neutral-600">{google ? t.deckHelpGoogle : t.deckHelp}</p>
        {decks.length > 0 && (
          <ul className="mb-4 divide-y divide-neutral-100 text-sm">
            {decks.map((d) => (
              <MaterialRow key={d.id} id={d.id} unitId={unit.id} title={d.title} detail={deckDetail(d.metadata, all)} removeLabel={all.common.remove} />
            ))}
          </ul>
        )}
        {!hasPdf && hasPptx && (
          <p className="mb-4 text-sm text-amber-800">
            {t.noPdf}
          </p>
        )}
<div className="flex flex-col gap-3">
          <DeckUploader
            unitId={unit.id}
            teacherId={user.id}
            label={decks.length ? t.replaceDeck : t.uploadDeck}
            lang={lang}
          />
          {google && <GoogleSlidesImport unitId={unit.id} lang={lang} config={google} />}
          <p className="text-xs text-neutral-500">{t.videoNotRead}</p>
        </div>
      </Card>

      <Card title={t.documents}>
        <p className="mb-4 text-sm text-neutral-600">{t.documentsHelp}</p>
        {documents.length > 0 && (
          <ul className="mb-4 divide-y divide-neutral-100 text-sm">
            {documents.map((d) => (
              <MaterialRow key={d.id} id={d.id} unitId={unit.id} title={d.title} detail={KIND_LABELS[d.kind]} removeLabel={all.common.remove} />
            ))}
          </ul>
        )}
        <DocumentUploader
          unitId={unit.id}
          teacherId={user.id}
          lang={lang}
          kinds={[
            { value: "reading", label: KIND_LABELS.reading },
            { value: "worksheet", label: KIND_LABELS.worksheet },
            { value: "rubric", label: KIND_LABELS.rubric },
            { value: "other", label: KIND_LABELS.other },
          ]}
        />
      </Card>

      <Link href={`/enseignant/unites/${unit.id}/banque`} className="rounded-2xl bg-white p-5 transition hover:bg-neutral-50 sm:p-6">
        <span className="text-lg font-semibold text-blue-800">{all.bank.link}</span>
        <span className="mt-1 block text-sm text-neutral-600">{all.bank.linkHint}</span>
      </Link>

      {slides.length > 0 && (
        <Card title={t.understandingTitle}>
          <p className="mb-4 text-sm text-neutral-600">{t.understandingHelp}</p>
          <UnderstandingCheck unitId={unit.id} slideCount={slides.length} lang={lang} />
        </Card>
      )}

      {slides.length > 0 && (
        <Card
          title={t.slidesTitle(slides.length)}
          action={
            videoSlides.length > 0 && (
              <span className={`text-sm ${missingTranscripts ? "text-amber-800" : "text-neutral-500"}`}>
                {t.videoSummary(videoSlides.length, missingTranscripts)}
              </span>
            )
          }
        >
          <p className="mb-4 text-sm text-neutral-600">{t.transcriptHelp}</p>
          <ol className="divide-y divide-neutral-100">
            {slides.map((s) => (
              <li key={s.id} className="py-3">
                <div className="flex gap-3">
                  <span className="w-8 shrink-0 text-right tabular-nums tracking-wide text-sm text-neutral-400">{s.number}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {previewLine(s.text) || <em className="font-normal text-neutral-400">{t.noText}</em>}
                    </p>
                    {s.notes && <p className="mt-0.5 truncate text-xs text-neutral-500">{t.notes} {s.notes}</p>}
                    {(meaningfulText(s.text) || s.notes) && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-neutral-500 hover:text-neutral-800">{t.seeText}</summary>
                        <div className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-3 text-xs whitespace-pre-line text-neutral-700">
                          {meaningfulText(s.text) && <p>{meaningfulText(s.text)}</p>}
                          {s.notes && (
                            <p>
                              <span className="font-medium">{t.notes} </span>
                              {s.notes}
                            </p>
                          )}
                        </div>
                      </details>
                    )}
                    {s.video_urls.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-xs text-blue-700 underline">
                        🎬 {titles[url] ?? url}
                      </a>
                    ))}
                    {(s.video_urls.length > 0 || s.video_transcript) && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-neutral-700">
                          {s.video_transcript ? t.transcriptSaved : t.pasteTranscript}
                        </summary>
                        <form action={saveSlideTranscript.bind(null, s.id, unit.id)} className="mt-2 flex flex-col gap-2">
                          <textarea
                            name="transcript"
                            rows={5}
                            defaultValue={s.video_transcript ?? ""}
                            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                            placeholder={t.transcriptPlaceholder}
                          />
                          <div>
                            <Button type="submit" variant="secondary" className="text-sm">
                              {all.common.save}
                            </Button>
                          </div>
                        </form>
                      </details>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}

function MaterialRow({ id, unitId, title, detail, removeLabel }: { id: string; unitId: string; title: string; detail: string; removeLabel: string }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2">
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        <span className="text-xs text-neutral-500">{detail}</span>
      </span>
      <form action={deleteMaterial.bind(null, id, unitId)}>
        <Button variant="link" type="submit">
          {removeLabel}
        </Button>
      </form>
    </li>
  );
}

type Meta = { format?: string; source?: string; page_count?: number; size?: number } | null;

function fmt(metadata: unknown) {
  return (metadata as Meta)?.format;
}

function deckDetail(metadata: unknown, t: TeacherDict) {
  const m = metadata as Meta;
  const parts = [m?.source === "google" ? t.upload.google.source : m?.format?.toUpperCase(), m?.page_count && t.common.slides(m.page_count), m?.size && t.unit.megabytes((m.size / 1024 / 1024).toFixed(1))];
  return parts.filter(Boolean).join(", ");
}

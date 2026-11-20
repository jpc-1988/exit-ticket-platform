import { notFound } from "next/navigation";
import { Breadcrumb, Button, Card } from "@/components/ui";
import { meaningfulText, previewLine } from "@/lib/materials/text";
import { requireTeacher } from "@/lib/teacher";
import { deleteMaterial, saveSlideTranscript } from "./actions";
import { UnderstandingCheck } from "./understanding-check";
import { DeckUploader, DocumentUploader } from "./uploader";

// Reading a 100-page deck (10 chunks) can take a while.
export const maxDuration = 300;

const KIND_LABELS = {
  slides: "Diaporama",
  reading: "Lecture / source",
  worksheet: "Exemple d'exercice",
  rubric: "Grille d'évaluation",
  transcript: "Transcription",
  other: "Autre",
} as const;

export default async function UnitPage({ params }: { params: Promise<{ unitId: string }> }) {
  const { unitId } = await params;
  const { supabase, user } = await requireTeacher();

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

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: "Mes niveaux" },
            { href: `/enseignant/cours/${unit.course.id}`, label: unit.course.name },
            { label: unit.title },
          ]}
        />
        <h1 className="text-2xl font-semibold">{unit.title}</h1>
      </div>

      <Card title="Diaporama de l'unité">
        <p className="mb-4 text-sm text-neutral-600">
          Déposez la version <strong>PDF</strong> (Google Slides : Fichier → Télécharger → PDF) : c&apos;est elle
          que l&apos;IA regarde, images comprises. Ajoutez aussi le <strong>.pptx</strong> si vous voulez que les
          notes de l&apos;orateur et les liens vidéo soient pris en compte. Aucune limite de taille : le PDF
          est découpé par paquets de 10 pages avant l&apos;envoi, et le .pptx est lu sur votre ordinateur
          (seul son texte est envoyé).
        </p>
        {decks.length > 0 && (
          <ul className="mb-4 divide-y divide-neutral-100 text-sm">
            {decks.map((d) => (
              <MaterialRow key={d.id} id={d.id} unitId={unit.id} title={d.title} detail={deckDetail(d.metadata)} />
            ))}
          </ul>
        )}
        {!hasPdf && hasPptx && (
          <p className="mb-4 text-sm text-amber-800">
            Sans PDF, l&apos;IA ne voit que le texte des diapositives, pas les images, cartes ou documents.
          </p>
        )}
        <DeckUploader
          unitId={unit.id}
          teacherId={user.id}
          label={decks.length ? "Remplacer ou compléter (PDF / PPTX)" : "Déposer le diaporama (PDF / PPTX)"}
        />
      </Card>

      <Card title="Documents complémentaires">
        <p className="mb-4 text-sm text-neutral-600">
          Lectures, sources, anciennes fiches d&apos;exercices (l&apos;IA s&apos;inspirera de leur style), grilles
          d&apos;évaluation. PDF, Word, PowerPoint ou texte, 50 Mo maximum par fichier. L&apos;IA ne les utilise que
          pour les quiz où vous les cochez.
        </p>
        {documents.length > 0 && (
          <ul className="mb-4 divide-y divide-neutral-100 text-sm">
            {documents.map((d) => (
              <MaterialRow key={d.id} id={d.id} unitId={unit.id} title={d.title} detail={KIND_LABELS[d.kind]} />
            ))}
          </ul>
        )}
        <DocumentUploader
          unitId={unit.id}
          teacherId={user.id}
          kinds={[
            { value: "reading", label: KIND_LABELS.reading },
            { value: "worksheet", label: KIND_LABELS.worksheet },
            { value: "rubric", label: KIND_LABELS.rubric },
            { value: "other", label: KIND_LABELS.other },
          ]}
        />
      </Card>

      {slides.length > 0 && (
        <Card title="Ce que l'IA comprend de vos diapositives">
          <p className="mb-4 text-sm text-neutral-600">
            Choisissez quelques diapositives : l&apos;IA décrit ce qu&apos;elle en retient, images comprises. Utile
            pour vérifier qu&apos;elle lit bien vos cartes et documents avant de lui confier un quiz.
          </p>
          <UnderstandingCheck unitId={unit.id} slideCount={slides.length} />
        </Card>
      )}

      {slides.length > 0 && (
        <Card
          title={`Diapositives (${slides.length})`}
          action={
            videoSlides.length > 0 && (
              <span className={`text-sm ${missingTranscripts ? "text-amber-800" : "text-neutral-500"}`}>
                {videoSlides.length} avec vidéo
                {missingTranscripts ? ` · ${missingTranscripts} sans transcription` : " · transcriptions complètes"}
              </span>
            )
          }
        >
          <p className="mb-4 text-sm text-neutral-600">
            Pour une vidéo YouTube : sous la vidéo, « … » → « Afficher la transcription », copiez le texte et
            collez-le ici. Sans transcription, l&apos;IA ne pose pas de question sur le contenu de la vidéo.
          </p>
          <ol className="divide-y divide-neutral-100">
            {slides.map((s) => (
              <li key={s.id} className="py-3">
                <div className="flex gap-3">
                  <span className="w-8 shrink-0 text-right tabular-nums tracking-wide text-sm text-neutral-400">{s.number}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {previewLine(s.text) || <em className="font-normal text-neutral-400">(pas de texte : l&apos;IA lira l&apos;image)</em>}
                    </p>
                    {s.notes && <p className="mt-0.5 truncate text-xs text-neutral-500">Notes : {s.notes}</p>}
                    {(meaningfulText(s.text) || s.notes) && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-neutral-500 hover:text-neutral-800">Voir le texte lu</summary>
                        <div className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-3 text-xs whitespace-pre-line text-neutral-700">
                          {meaningfulText(s.text) && <p>{meaningfulText(s.text)}</p>}
                          {s.notes && (
                            <p>
                              <span className="font-medium">Notes : </span>
                              {s.notes}
                            </p>
                          )}
                        </div>
                      </details>
                    )}
                    {s.video_urls.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-xs text-blue-700 underline">
                        🎬 {url}
                      </a>
                    ))}
                    {(s.video_urls.length > 0 || s.video_transcript) && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-neutral-700">
                          {s.video_transcript ? "Transcription enregistrée — modifier" : "Coller la transcription"}
                        </summary>
                        <form action={saveSlideTranscript.bind(null, s.id, unit.id)} className="mt-2 flex flex-col gap-2">
                          <textarea
                            name="transcript"
                            rows={5}
                            defaultValue={s.video_transcript ?? ""}
                            className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                            placeholder="Texte de la vidéo, ou une phrase qui la résume si elle est surtout visuelle."
                          />
                          <div>
                            <Button type="submit" variant="secondary" className="text-sm">
                              Enregistrer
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

function MaterialRow({ id, unitId, title, detail }: { id: string; unitId: string; title: string; detail: string }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2">
      <span className="min-w-0">
        <span className="block truncate font-medium">{title}</span>
        <span className="text-xs text-neutral-500">{detail}</span>
      </span>
      <form action={deleteMaterial.bind(null, id, unitId)}>
        <Button variant="link" type="submit">
          Retirer
        </Button>
      </form>
    </li>
  );
}

type Meta = { format?: string; page_count?: number; size?: number } | null;

function fmt(metadata: unknown) {
  return (metadata as Meta)?.format;
}

function deckDetail(metadata: unknown) {
  const m = metadata as Meta;
  const parts = [m?.format?.toUpperCase(), m?.page_count && `${m.page_count} diapositives`, m?.size && `${(m.size / 1024 / 1024).toFixed(1)} Mo`];
  return parts.filter(Boolean).join(" · ");
}

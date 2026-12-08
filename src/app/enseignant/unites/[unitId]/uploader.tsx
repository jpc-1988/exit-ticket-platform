"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Notice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { teacherDict } from "@/lib/i18n/teacher";
import type { GoogleConfig } from "@/lib/google/config";
import { importGoogleSlides, registerDocument, registerPdfDeck, registerPptxDeck, type MaterialKind } from "./actions";

const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024; // Supabase free plan, per file

type Status = { tone: "info" | "success" | "error"; text: string } | null;

function useUpload(failed: string) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function run(files: FileList | null, handle: (file: File) => Promise<void>) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        try {
          await handle(file);
        } catch (e) {
          console.error(e);
          setStatus({ tone: "error", text: `${file.name} : ${e instanceof Error ? e.message : failed}` });
        }
      }
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    }
  }

  return { inputRef, busy, status, setStatus, run };
}

function FilePicker({
  label,
  accept,
  busy,
  inputRef,
  onFiles,
  multiple,
  processing,
}: {
  processing: string;
  label: string;
  accept: string;
  busy: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFiles: (files: FileList | null) => void;
  multiple?: boolean;
}) {
  return (
    <label
      className={`inline-flex cursor-pointer items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 py-2 font-medium hover:bg-neutral-50 ${busy ? "pointer-events-none opacity-50" : ""}`}
    >
      {busy ? processing : label}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        disabled={busy}
        onChange={(e) => onFiles(e.target.files)}
      />
    </label>
  );
}

/** Slide deck: PDF is split into page chunks in the browser; PPTX is parsed locally. */
export function DeckUploader({ unitId, teacherId, label, lang }: { unitId: string; teacherId: string; label: string; lang: string }) {
  const t = teacherDict(lang).upload;
  const { inputRef, busy, status, setStatus, run } = useUpload(t.failed);

  async function handle(file: File) {
    const name = file.name.toLowerCase();

    if (name.endsWith(".pptx")) {
      setStatus({ tone: "info", text: t.readingLocal(file.name) });
      const { extractPptxSlides } = await import("@/lib/materials/pptx");
      const slides = await extractPptxSlides(await file.arrayBuffer());
      setStatus({ tone: "info", text: t.saving(slides.length) });
      const result = await registerPptxDeck({ unitId, fileName: file.name, size: file.size, slides });
      setStatus(result.ok ? { tone: "success", text: `${file.name} : ${result.summary}` } : { tone: "error", text: `${file.name} : ${result.error}` });
      return;
    }

    if (!name.endsWith(".pdf")) {
      setStatus({ tone: "error", text: `${file.name} : ${t.deckFormat}` });
      return;
    }

    setStatus({ tone: "info", text: t.splitting(file.name) });
    const { splitPdf } = await import("@/lib/materials/split-pdf");
    const { pageCount, chunks } = await splitPdf(file, (done, total) =>
      setStatus({ tone: "info", text: t.splitProgress(done, total) }),
    );

    const supabase = createClient();
    const batch = crypto.randomUUID();
    const uploaded: { path: string; from: number; to: number }[] = [];
    for (const [i, chunk] of chunks.entries()) {
      setStatus({ tone: "info", text: t.sendingPart(i + 1, chunks.length) });
      const path = `${teacherId}/${unitId}/${batch}/p${String(chunk.from).padStart(4, "0")}-${chunk.to}.pdf`;
      const { error } = await supabase.storage
        .from("materials")
        .upload(path, new Blob([chunk.bytes as BlobPart], { type: "application/pdf" }), {
          contentType: "application/pdf",
        });
      if (error) {
        if (uploaded.length) await supabase.storage.from("materials").remove(uploaded.map((u) => u.path));
        throw new Error(t.sendFailed(error.message));
      }
      uploaded.push({ path, from: chunk.from, to: chunk.to });
    }

    setStatus({ tone: "info", text: t.readingSlides(pageCount) });
    const result = await registerPdfDeck({ unitId, fileName: file.name, size: file.size, pageCount, chunks: uploaded });
    setStatus(result.ok ? { tone: "success", text: `${file.name} : ${result.summary}` } : { tone: "error", text: `${file.name} : ${result.error}` });
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <FilePicker
          label={label}
          accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          busy={busy}
          inputRef={inputRef}
          multiple
          processing={t.processing}
          onFiles={(files) => run(files, handle)}
        />
      </div>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
    </div>
  );
}

/**
 * Google Slides: the teacher picks a deck in the Google Picker (scope drive.file,
 * which opens only that file); the server exports it to PDF and reads the notes.
 */
export function GoogleSlidesImport({ unitId, lang, config }: { unitId: string; lang: string; config: GoogleConfig }) {
  const t = teacherDict(lang).upload;
  const g = t.google;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function start() {
    setBusy(true);
    setStatus({ tone: "info", text: g.signingIn });
    try {
      const { googleAccessToken, pickPresentation, GoogleCancelled } = await import("@/lib/google/browser");
      const { SCOPE_DRIVE_FILE } = await import("@/lib/google/config");
      let token: string;
      try {
        token = await googleAccessToken(config.clientId, [SCOPE_DRIVE_FILE]);
      } catch (e) {
        if (e instanceof GoogleCancelled) return setStatus({ tone: "info", text: g.cancelled });
        throw e;
      }
      setStatus({ tone: "info", text: g.picking });
      const doc = await pickPresentation({ token, apiKey: config.apiKey, appId: config.appId, locale: lang, title: g.pickerTitle });
      if (!doc) return setStatus(null);
      setStatus({ tone: "info", text: g.importing(doc.name ?? "Google Slides") });
      const result = await importGoogleSlides({ unitId, fileId: doc.id, accessToken: token });
      setStatus(
        result.ok
          ? { tone: "success", text: `${doc.name ?? "Google Slides"} : ${result.summary}` }
          : { tone: "error", text: result.error },
      );
      if (result.ok) router.refresh();
    } catch (e) {
      console.error(e);
      setStatus({ tone: "error", text: e instanceof Error && e.message === "popup" ? g.popup : g.scriptFailed });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <button
          type="button"
          onClick={start}
          disabled={busy}
          className="inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 py-2 font-medium hover:bg-neutral-50 disabled:pointer-events-none disabled:opacity-50"
        >
          {busy ? t.processing : g.button}
        </button>
      </div>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
    </div>
  );
}

/** Supporting document: uploaded as-is (≤ 50 MB), text extracted on the server. */
export function DocumentUploader({
  unitId,
  teacherId,
  kinds,
  onUploaded,
  label,
  lang,
}: {
  lang: string;
  unitId: string;
  teacherId: string;
  kinds: { value: Exclude<MaterialKind, "slides">; label: string }[];
  /** Called with the new material's id (e.g. to tick it in the quiz form). */
  onUploaded?: (id: string) => void;
  label?: string;
}) {
  const t = teacherDict(lang).upload;
  const { inputRef, busy, status, setStatus, run } = useUpload(t.failed);
  const [kind, setKind] = useState(kinds[0].value);

  async function handle(file: File) {
    if (file.size > MAX_DOCUMENT_BYTES) {
      setStatus({ tone: "error", text: t.tooBig(file.name) });
      return;
    }
    setStatus({ tone: "info", text: t.sending(file.name) });
    const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "bin";
    const path = `${teacherId}/${unitId}/${crypto.randomUUID()}.${ext}`;
    const supabase = createClient();
    const { error } = await supabase.storage
      .from("materials")
      .upload(path, file, { contentType: file.type || undefined });
    if (error) throw new Error(t.sendFailed(error.message));

    setStatus({ tone: "info", text: t.reading(file.name) });
    const result = await registerDocument({ unitId, path, fileName: file.name, mime: file.type, size: file.size, kind });
    if (result.ok && result.id) onUploaded?.(result.id);
    setStatus(result.ok ? { tone: "success", text: `${file.name} : ${result.summary}` } : { tone: "error", text: `${file.name} : ${result.error}` });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          className="rounded-lg border border-neutral-300 bg-white px-3 py-2"
          aria-label={t.kind}
        >
          {kinds.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <FilePicker
          label={label ?? t.addDocument}
          accept=".pdf,.docx,.pptx,.txt,.md"
          busy={busy}
          inputRef={inputRef}
          multiple
          processing={t.processing}
          onFiles={(files) => run(files, handle)}
        />
      </div>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
    </div>
  );
}

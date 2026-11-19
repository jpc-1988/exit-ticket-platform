"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Notice } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { registerMaterial, type MaterialKind } from "./actions";

const MAX_BYTES = 50 * 1024 * 1024; // Supabase free-plan limit per file

type Status = { tone: "info" | "success" | "error"; text: string } | null;

export function Uploader({
  unitId,
  teacherId,
  accept,
  label,
  kinds,
}: {
  unitId: string;
  teacherId: string;
  accept: string;
  label: string;
  /** One kind → no selector. Several → the teacher picks. */
  kinds: { value: MaterialKind; label: string }[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<MaterialKind>(kinds[0].value);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    const supabase = createClient();
    try {
      for (const file of Array.from(files)) {
        if (file.size > MAX_BYTES) {
          setStatus({ tone: "error", text: `${file.name} dépasse 50 Mo. Compressez-le ou divisez-le.` });
          continue;
        }
        setStatus({ tone: "info", text: `Envoi de ${file.name}…` });
        const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "bin";
        const path = `${teacherId}/${unitId}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from("materials")
          .upload(path, file, { contentType: file.type || undefined, upsert: false });
        if (error) {
          setStatus({ tone: "error", text: `Envoi impossible : ${error.message}` });
          continue;
        }

        setStatus({ tone: "info", text: `Lecture de ${file.name}…` });
        const result = await registerMaterial({
          unitId,
          path,
          fileName: file.name,
          mime: file.type,
          size: file.size,
          kind,
        });
        setStatus(
          result.ok
            ? { tone: "success", text: `${file.name} : ${result.summary}` }
            : { tone: "error", text: `${file.name} : ${result.error}` },
        );
      }
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {kinds.length > 1 && (
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as MaterialKind)}
            className="rounded-md border border-neutral-300 bg-white px-3 py-2"
            aria-label="Type de document"
          >
            {kinds.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        )}
        <label
          className={`inline-flex cursor-pointer items-center justify-center rounded-md border border-neutral-300 bg-white px-4 py-2 font-medium hover:bg-neutral-50 ${busy ? "pointer-events-none opacity-50" : ""}`}
        >
          {busy ? "Traitement…" : label}
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => handleFiles(e.target.files)}
          />
        </label>
      </div>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
    </div>
  );
}

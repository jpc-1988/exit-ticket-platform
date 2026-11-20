import Link from "next/link";
import type { Brief } from "@/lib/brief";
import { AutoRefreshWait } from "./auto-refresh-wait";
import { BriefRewriteButton } from "./brief-rewrite-button";

/**
 * « Pour le prochain cours »: what to re-teach (AI, from aggregates), what
 * is acquired, and the students to see (names from the code, never the AI).
 */
export function BriefCard({
  sessionId,
  brief,
  writing,
  toSee,
  title = "Pour le prochain cours",
  quizLink,
}: {
  sessionId: string;
  brief: Brief | null;
  writing: boolean;
  toSee: { name: string; why: string; href: string }[];
  title?: string;
  quizLink?: { href: string; label: string };
}) {
  return (
    <section className="rounded-2xl bg-white p-5 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {quizLink && (
          <Link href={quizLink.href} className="text-sm font-medium text-blue-800 underline-offset-2 hover:underline">
            {quizLink.label}
          </Link>
        )}
      </div>
      {brief && (
        <p className="mb-4 text-sm text-neutral-600">
          {brief.stage === "exercises" ? "D'après le quiz et les exercices." : "D'après le quiz. Mis à jour quand l'échéance des exercices est passée."}
        </p>
      )}
      {brief ? (
        <div className="flex flex-col gap-5">
          {brief.reprendre.length > 0 && (
            <ol className="flex flex-col">
              {brief.reprendre.map((r, i) => (
                <li key={r.point} className={`grid grid-cols-[28px_1fr] gap-3 py-4 ${i > 0 ? "border-t border-neutral-200" : "pt-1"}`}>
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-blue-100 text-sm font-semibold text-blue-800">{i + 1}</span>
                  <div>
                    <p className="font-semibold">{r.point}</p>
                    <p className="mt-1 text-[15px] leading-relaxed text-neutral-700">{r.why}</p>
                    <p className="mt-2 rounded-xl bg-paper px-4 py-2.5 text-[15px] leading-relaxed">
                      <span className="font-semibold text-blue-800">
                        Activité, 5 min{r.slides.length > 0 && `, diapo${r.slides.length > 1 ? "s" : ""} ${r.slides.join(", ")}`}.
                      </span>{" "}
                      {r.activity}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p className="text-[15px]">
            <span className="font-semibold">Acquis, inutile de refaire : </span>
            {brief.acquis}
          </p>
          {toSee.length > 0 && (
            <div>
              <h3 className="font-semibold">Élèves à voir</h3>
              <ul className="mt-2 flex flex-col">
                {toSee.map((s) => (
                  <li key={s.href + s.why} className="grid grid-cols-[110px_1fr] gap-3 border-t border-neutral-200 py-2 text-[15px]">
                    <Link href={s.href} className="font-medium text-blue-800 underline-offset-2 hover:underline">
                      {s.name}
                    </Link>
                    <span className="text-neutral-600">{s.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-4">
            {brief.reprendre.length > 0 && (
              <a
                href={`/projection/${sessionId}/ouverture`}
                target="_blank"
                rel="noopener"
                className="rounded-xl bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800"
              >
                Projeter ou télécharger en PDF
              </a>
            )}
            <BriefRewriteButton sessionId={sessionId} />
          </div>
        </div>
      ) : writing ? (
        <AutoRefreshWait label="Rédaction en cours…" />
      ) : (
        <BriefRewriteButton sessionId={sessionId} label="Rédiger maintenant" />
      )}
    </section>
  );
}

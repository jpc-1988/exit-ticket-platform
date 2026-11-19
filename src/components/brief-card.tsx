import Link from "next/link";
import type { Brief } from "@/lib/brief";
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
    <section className="rounded-lg border border-blue-200 bg-blue-50/40 p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <span className="text-xs text-neutral-500">
          {quizLink && (
            <Link href={quizLink.href} className="mr-2 underline-offset-2 hover:underline">
              {quizLink.label}
            </Link>
          )}
          {brief ? (brief.stage === "exercises" ? "d'après le quiz et les exercices" : "d'après le quiz ; mis à jour après l'échéance des exercices") : ""}
        </span>
      </div>
      {brief ? (
        <div className="flex flex-col gap-4 text-sm">
          {brief.reprendre.length > 0 && (
            <div>
              <h3 className="font-medium">À reprendre en début de cours</h3>
              <ol className="mt-2 flex list-decimal flex-col gap-3 pl-5">
                {brief.reprendre.map((r) => (
                  <li key={r.point}>
                    <p className="font-medium">
                      {r.point}
                      {r.slides.length > 0 && <span className="ml-2 font-normal text-neutral-500">diapo{r.slides.length > 1 ? "s" : ""} {r.slides.join(", ")}</span>}
                    </p>
                    <p className="text-neutral-700">{r.why}</p>
                    <p className="mt-1">
                      <span className="text-neutral-500">Activité (5 min) : </span>
                      {r.activity}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p>
            <span className="font-medium">Acquis, inutile de refaire : </span>
            {brief.acquis}
          </p>
          {toSee.length > 0 && (
            <div>
              <h3 className="font-medium">Élèves à voir</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {toSee.map((s) => (
                  <li key={s.href + s.why}>
                    <Link href={s.href} className="font-medium underline-offset-2 hover:underline">
                      {s.name}
                    </Link>{" "}
                    <span className="text-neutral-600">· {s.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <BriefRewriteButton sessionId={sessionId} />
        </div>
      ) : writing ? (
        <p className="text-sm text-neutral-600">Rédaction en cours (quelques secondes) : rechargez la page.</p>
      ) : (
        <BriefRewriteButton sessionId={sessionId} label="Rédiger maintenant" />
      )}
    </section>
  );
}

import Link from "next/link";
import type { Brief } from "@/lib/brief";
import { teacherDict } from "@/lib/i18n/teacher";
import { AutoRefreshWait } from "./auto-refresh-wait";
import { Section, buttonClass } from "./ui";
import { BriefRewriteButton } from "./brief-rewrite-button";
import { FeedbackControl } from "./feedback-control";
import { briefTarget, feedbackKey, type CurrentFeedback } from "@/lib/feedback";

/**
 * « Pour le prochain cours »: what to re-teach (AI, from aggregates), what
 * is acquired, and the students to see (names from the code, never the AI).
 */
export function BriefCard({
  sessionId,
  brief,
  writing,
  toSee,
  title,
  quizLink,
  feedback,
  lang,
}: {
  /** The teacher's verdicts on the brief's points; no controls when absent. */
  feedback?: Record<string, CurrentFeedback>;
  sessionId: string;
  brief: Brief | null;
  writing: boolean;
  toSee: { name: string; why: string; href: string }[];
  title?: string;
  quizLink?: { href: string; label: string };
  lang: string;
}) {
  const t = teacherDict(lang).brief;
  const link = "text-blue-700 underline underline-offset-2 hover:text-blue-900";
  return (
    <Section
      title={title ?? t.title}
      aside={
        quizLink && (
          <Link href={quizLink.href} className={link}>
            {quizLink.label}
          </Link>
        )
      }
    >
      {brief && <p className="-mt-2 mb-4 text-[13px] text-neutral-500">{brief.stage === "exercises" ? t.fromQuizAndPractice : t.fromQuiz}</p>}
      {brief ? (
        <div className="flex flex-col gap-5">
          {brief.reprendre.length > 0 && (
            <ol className="border-b border-neutral-200">
              {brief.reprendre.map((r, i) => (
                <li key={r.point} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 border-t border-neutral-200 py-4 first:border-t-0 first:pt-1">
                  <span aria-hidden className="text-4xl leading-none font-extrabold text-ink">
                    {i + 1}
                  </span>
                  <div>
                    <p className="text-[17px] font-bold">{r.point}</p>
                    <p className="mt-1 leading-relaxed text-neutral-600">{r.why}</p>
                    <p className="mt-3 bg-wash px-4 py-2.5 leading-relaxed">
                      <span className="font-semibold text-blue-800">{t.activity(r.slides)}</span> {r.activity}
                    </p>
                    {feedback && (
                      <div className="mt-2">
                        <FeedbackControl sessionId={sessionId} kind="brief" targetId={briefTarget(brief.written_at, i)} current={feedback[feedbackKey("brief", briefTarget(brief.written_at, i))]} lang={lang} />
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div>
            <p>
              {/* The label promises something to skip: not shown when the sentence says nothing is solid yet. */}
              {!brief.nothing_acquired && <span className="font-bold">{t.acquired}</span>}
              {brief.acquis}
            </p>
            {feedback && (
              <div className="mt-2">
                <FeedbackControl sessionId={sessionId} kind="brief" targetId={briefTarget(brief.written_at, "acquis")} current={feedback[feedbackKey("brief", briefTarget(brief.written_at, "acquis"))]} lang={lang} />
              </div>
            )}
          </div>
          {toSee.length > 0 && (
            <div>
              <h3 className="font-bold">{t.studentsToSee}</h3>
              <ul className="mt-2 border-b border-neutral-200">
                {toSee.map((s) => (
                  <li key={s.href + s.why} className="grid grid-cols-[110px_1fr] gap-3 border-t border-neutral-200 py-2">
                    <Link href={s.href} className={`font-medium ${link}`}>
                      {s.name}
                    </Link>
                    <span className="text-neutral-600">{s.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-5">
            {brief.reprendre.length > 0 && (
              <a href={`/projection/${sessionId}/ouverture`} target="_blank" rel="noopener" className={`${buttonClass("secondary")} print:hidden`}>
                {t.project}
              </a>
            )}
            <BriefRewriteButton sessionId={sessionId} lang={lang} />
          </div>
        </div>
      ) : writing ? (
        <AutoRefreshWait label={t.writingNow} giveUp={teacherDict(lang).common.takingLong} />
      ) : (
        <BriefRewriteButton sessionId={sessionId} label={t.writeNow} lang={lang} />
      )}
    </Section>
  );
}

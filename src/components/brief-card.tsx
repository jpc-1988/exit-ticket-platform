import Link from "next/link";
import type { Brief } from "@/lib/brief";
import { teacherDict } from "@/lib/i18n/teacher";
import { AutoRefreshWait } from "./auto-refresh-wait";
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
  return (
    <section className="rounded-2xl bg-white p-5 sm:p-6">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">{title ?? t.title}</h2>
        {quizLink && (
          <Link href={quizLink.href} className="text-sm font-medium text-blue-800 underline-offset-2 hover:underline">
            {quizLink.label}
          </Link>
        )}
      </div>
      {brief && (
        <p className="mb-4 text-sm text-neutral-600">
          {brief.stage === "exercises" ? t.fromQuizAndPractice : t.fromQuiz}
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
                      <span className="font-semibold text-blue-800">{t.activity(r.slides)}</span>{" "}
                      {r.activity}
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
            <p className="text-[15px]">
              <span className="font-semibold">{t.acquired}</span>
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
              <h3 className="font-semibold">{t.studentsToSee}</h3>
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
    </section>
  );
}

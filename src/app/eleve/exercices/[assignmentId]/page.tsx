import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ExerciseContent } from "@/lib/ai/exercises";
import { errorIndex } from "@/lib/errors";
import { isRtl } from "@/lib/i18n/languages";
import { accommodationsFor, requireStudent } from "@/lib/student";
import { StudentFrame } from "@/components/student-ui";
import { ExerciseRunner, type QuizReviewItem } from "./exercise-runner";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await requireStudent();
  return { title: `${t.myPractice} · Exit Ticket` };
}

export default async function ExercisePage({ params }: { params: Promise<{ assignmentId: string }> }) {
  const { assignmentId } = await params;
  const { student, admin, lang, t, sectionName } = await requireStudent();

  const { data: a } = await admin
    .from("assignments")
    .select("id, student_id, status, round, optional, answers, release_at, set:exercise_sets(objective_key, group_key, mandatory, minutes, content, session:sessions(id, settings, errors, items(id, objective_key, type, prompt, options, correct_option, rubric, misconceptions, explanation, excluded, is_spaced_review)))")
    .eq("id", assignmentId)
    .maybeSingle();
  if (!a || a.student_id !== student.id || !a.set || new Date(a.release_at) > new Date()) notFound();

  const contentLang = ((a.set.session?.settings as { language?: string } | null)?.language ?? lang) as string;

  if (a.status === "completed") {
    return (
      <StudentFrame lang={lang} bar={{ title: sectionName }}>
        <div className="my-auto flex flex-col items-center gap-3 py-16 text-center">
          <span aria-hidden className="grid h-14 w-14 place-items-center bg-green-700 text-2xl text-white">✓</span>
          <p className="text-2xl font-bold">{t.practiceDone}</p>
          <Link href="/eleve" className="mt-4 font-medium text-blue-700 underline underline-offset-2">
            {t.backHome}
          </Link>
        </div>
      </StudentFrame>
    );
  }

  const content = a.set.content as ExerciseContent;
  const round = content.rounds[a.round - 1] ?? content.rounds[0];

  // "Back to the quiz": this student's missed questions, those tied to the
  // practice's target first, with the right answer and the explanation
  // written at generation time.
  let review: QuizReviewItem[] = [];
  if (a.round === 1 && a.set.session) {
    const set = a.set;
    const quizItems = set.session!.items.filter((i) => !i.excluded && !i.is_spaced_review);
    const idx = errorIndex(set.session!.errors, quizItems);
    const { data: responses } = await admin
      .from("responses")
      .select("item_id, score, answer, error_key")
      .eq("student_id", student.id)
      .in("item_id", quizItems.map((i) => i.id));
    const responseOf = (id: string) => responses?.find((r) => r.item_id === id);
    const targeted = (i: (typeof quizItems)[number]) => {
      const r = responseOf(i.id);
      const key = i.type === "mcq" ? idx.keyOf(i, (r?.answer as { choice?: number } | undefined)?.choice ?? -1) : r?.error_key;
      return key === set.group_key || i.objective_key === set.objective_key;
    };
    review = quizItems
      .filter((i) => Number(responseOf(i.id)?.score ?? 0) < 1)
      .sort((x, y) => Number(targeted(y)) - Number(targeted(x)))
      .slice(0, 4)
      .map((i) => ({
        prompt: i.prompt,
        answer:
          i.type === "mcq"
            ? ((i.options as string[] | null) ?? [])[i.correct_option ?? 0] ?? ""
            : ((i.rubric as { expected?: string } | null)?.expected ?? ""),
        explanation: i.explanation ?? "",
      }));
  }

  // Practice steps carry their feedback (shown right after each step).
  // Re-check answer keys never leave the server.
  const recheck = (round.recheck ?? []).map((q) => ({ prompt: q.prompt, options: q.options }));
  const help = await accommodationsFor(admin, student.id);
  const saved = ((a.answers ?? {}) as Record<string, unknown>)[`round${a.round}`];

  return (
    <StudentFrame lang={contentLang} dir={isRtl(contentLang) ? "rtl" : undefined}>
      <ExerciseRunner
        key={a.round}
        lang={lang}
        assignmentId={a.id}
        round={a.round}
        mandatory={a.set.mandatory && !a.optional}
        title={round.title}
        intro={round.intro}
        steps={round.steps}
        recheck={recheck}
        review={review}
        saved={Array.isArray(saved) ? (saved as unknown[]) : []}
        readAloud={help.readAloud}
        sectionName={sectionName}
      />
    </StudentFrame>
  );
}

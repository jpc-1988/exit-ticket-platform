import { QuizEvidence } from "@/components/quiz-evidence";
import { requireTeacher } from "@/lib/teacher";

export const dynamic = "force-dynamic";

/** One student, one quiz: answers, practice and re-checks (see QuizEvidence). */
export default async function StudentReviewPage({ params }: { params: Promise<{ sessionId: string; studentId: string }> }) {
  const { sessionId, studentId } = await params;
  await requireTeacher();
  return <QuizEvidence sessionId={sessionId} studentId={studentId} />;
}

import { QuizEvidence } from "@/components/quiz-evidence";
import { requireSpecialist } from "@/lib/teacher";

export const dynamic = "force-dynamic";

/** One quiz of one student, read-only for the learning specialist. */
export default async function SpecialistQuizPage({ params }: { params: Promise<{ studentId: string; sessionId: string }> }) {
  const { studentId, sessionId } = await params;
  const { supabase, user } = await requireSpecialist();
  // RLS refuses the row if the student is not in a class shared with her.
  await supabase.from("access_log").insert({ actor_id: user.id, student_id: studentId, action: "view_quiz" });
  return <QuizEvidence sessionId={sessionId} studentId={studentId} />;
}

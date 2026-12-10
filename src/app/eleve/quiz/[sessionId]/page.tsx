import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isRtl } from "@/lib/i18n/languages";
import { accommodationsFor, deadlineFor, requireStudent } from "@/lib/student";
import { QuizRunner } from "./quiz-runner";
import { StudentFrame } from "@/components/student-ui";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await requireStudent();
  return { title: `${t.titleQuiz} · Exit Ticket` };
}

export default async function StudentQuizPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { student, admin, lang, t, sectionName } = await requireStudent();

  const { data: session } = await admin
    .from("sessions")
    .select("id, status, section_id, duration_seconds, settings")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session || session.section_id !== student.section_id) notFound();

  let { data: sub } = await admin
    .from("submissions")
    .select("started_at, submitted_at")
    .eq("session_id", session.id)
    .eq("student_id", student.id)
    .maybeSingle();

  if (!sub && session.status === "open") {
    // First visit: the personal timer starts now. A student who shows up is not absent.
    const { data: created } = await admin
      .from("submissions")
      .upsert({ session_id: session.id, student_id: student.id }, { onConflict: "session_id,student_id", ignoreDuplicates: true })
      .select("started_at, submitted_at")
      .maybeSingle();
    sub = created ?? (await admin.from("submissions").select("started_at, submitted_at").eq("session_id", session.id).eq("student_id", student.id).maybeSingle()).data;
    await admin.from("session_absences").delete().eq("session_id", session.id).eq("student_id", student.id);
  }

  const finished = !sub || Boolean(sub.submitted_at) || session.status !== "open";
  if (finished) {
    return (
      <Shell lang={lang} bar={{ title: sectionName }}>
        <div className="my-auto flex flex-col items-center gap-3 py-16 text-center">
          <span aria-hidden className="grid h-14 w-14 place-items-center bg-green-700 text-2xl text-white">✓</span>
          <p className="text-2xl font-bold">{t.doneToday}</p>
          <p className="text-neutral-600">{sub ? t.answersSaved : t.quizClosed}</p>
          {/* Practice is written only when the teacher closes the quiz: the same « may » for everyone. */}
          {sub && <p className="mt-3 max-w-sm border-t border-neutral-200 pt-4 font-medium">{t.comeBackLater}</p>}
          <Link href="/eleve" className="mt-4 font-medium text-blue-700 underline underline-offset-2">
            {t.backHome}
          </Link>
        </div>
      </Shell>
    );
  }

  // Never send answer keys, rubrics, misconceptions or explanations to the browser.
  const { data: items } = await admin
    .from("items")
    .select("id, position, type, prompt, options")
    .eq("session_id", session.id)
    .eq("excluded", false)
    .order("position");
  const { data: responses } = await admin
    .from("responses")
    .select("item_id, answer")
    .eq("student_id", student.id)
    .in("item_id", (items ?? []).map((i) => i.id));

  const help = await accommodationsFor(admin, student.id);
  const saved: Record<string, { choice?: number; text?: string }> = {};
  for (const r of responses ?? []) saved[r.item_id] = r.answer as { choice?: number; text?: string };

  return (
    <Shell lang={lang} contentLang={(session.settings as { language?: string } | null)?.language ?? lang}>
      <QuizRunner
        lang={lang}
        sessionId={session.id}
        deadline={deadlineFor(sub!.started_at, session.duration_seconds, help.extraTimePct).toISOString()}
        readAloud={help.readAloud}
        sectionName={sectionName}
        items={(items ?? []).map((i) => ({
          id: i.id,
          type: i.type,
          prompt: i.prompt,
          options: (i.options as string[] | null) ?? [],
        }))}
        saved={saved}
      />
    </Shell>
  );
}

/** Interface in the class language; question text may be in the quiz's own language. */
function Shell({ lang, contentLang, bar, children }: { lang: string; contentLang?: string; bar?: { title: string }; children: React.ReactNode }) {
  const l = contentLang ?? lang;
  return (
    <StudentFrame lang={l} dir={isRtl(l) ? "rtl" : undefined} bar={bar}>
      {children}
    </StudentFrame>
  );
}

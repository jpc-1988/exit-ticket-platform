import { SignOutButton } from "@/components/sign-out-button";
import { requireStudent } from "@/lib/student";
import { JoinForm } from "./join-form";

export const metadata = { title: "Mon espace · Exit Ticket" };
export const dynamic = "force-dynamic";

export default async function StudentHome() {
  const { student, admin } = await requireStudent();

  const { data: open } = await admin
    .from("sessions")
    .select("id, submissions(student_id, submitted_at)")
    .eq("section_id", student.section_id)
    .eq("status", "open");
  const pending = (open ?? []).filter(
    (s) => !s.submissions.some((sub) => sub.student_id === student.id && sub.submitted_at),
  );

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Bonjour, {student.first_name} !</h1>
        <SignOutButton />
      </header>
      <section className="mt-8 rounded-lg border border-neutral-200 p-6">
        {pending.length > 0 ? (
          <>
            <p className="font-medium">Un quiz est ouvert.</p>
            <p className="mt-1 mb-4 text-sm text-neutral-600">Entre le code affiché au tableau.</p>
            <JoinForm />
          </>
        ) : (
          <>
            <p className="font-medium">C&apos;est fini pour aujourd&apos;hui.</p>
            <p className="mt-1 mb-4 text-sm text-neutral-600">
              Quand ton professeur lancera le quiz, entre le code affiché au tableau.
            </p>
            <JoinForm />
          </>
        )}
      </section>
    </main>
  );
}

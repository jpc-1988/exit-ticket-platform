import { SignOutButton } from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Mon espace · Exit Ticket" };

export default async function StudentHome() {
  const supabase = await createClient();
  // RLS: a student can read only their own row.
  const { data: student } = await supabase.from("students").select("first_name").maybeSingle();

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Bonjour{student ? `, ${student.first_name}` : ""} !</h1>
        <SignOutButton />
      </header>
      <section className="mt-8 rounded-lg border border-neutral-200 p-6">
        <p className="font-medium">C&apos;est fini pour aujourd&apos;hui.</p>
        <p className="mt-1 text-sm text-neutral-600">
          Quand ton professeur lancera le quiz, entre le code affiché au tableau.
        </p>
      </section>
    </main>
  );
}

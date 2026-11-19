import { SignOutButton } from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Tableau de bord · Exit Ticket" };

export default async function TeacherHome() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: teacher } = await supabase
    .from("teachers")
    .select("display_name")
    .eq("id", user!.id)
    .single();
  const { count: courseCount } = await supabase
    .from("courses")
    .select("id", { count: "exact", head: true });

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">
          Bonjour{teacher?.display_name ? `, ${teacher.display_name}` : ""}
        </h1>
        <SignOutButton />
      </header>
      <section className="mt-8 rounded-lg border border-neutral-200 p-6">
        <h2 className="font-medium">Mes cours</h2>
        <p className="mt-2 text-sm text-neutral-600">
          {courseCount
            ? `${courseCount} cours.`
            : "Aucun cours pour l'instant. La création des cours, unités et classes arrive dans la prochaine étape."}
        </p>
      </section>
    </main>
  );
}

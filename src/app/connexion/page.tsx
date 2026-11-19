import Link from "next/link";
import { TeacherAuthForm } from "./teacher-auth-form";

export const metadata = { title: "Connexion enseignant · Exit Ticket" };

export default function TeacherLoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold">Espace enseignant</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Élève ? <Link href="/eleve/connexion" className="underline">Connexion élève</Link>
        </p>
      </div>
      <TeacherAuthForm />
    </main>
  );
}

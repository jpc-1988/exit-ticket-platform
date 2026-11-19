import Link from "next/link";
import { StudentLoginForm } from "./student-login-form";

export const metadata = { title: "Connexion élève · Exit Ticket" };

export default function StudentLoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-semibold">Espace élève</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Professeur ? <Link href="/connexion" className="underline">Connexion enseignant</Link>
        </p>
      </div>
      <StudentLoginForm />
    </main>
  );
}

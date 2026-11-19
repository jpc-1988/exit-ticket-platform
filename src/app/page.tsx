import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-8 px-4">
      <div>
        <h1 className="text-3xl font-semibold">Exit Ticket</h1>
        <p className="mt-2 text-neutral-600">
          Vérifier en fin de cours ce qui a été compris, et aider ceux qui en ont besoin.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <Link
          href="/eleve/connexion"
          className="rounded-md bg-neutral-900 px-4 py-3 text-center font-medium text-white hover:bg-neutral-700"
        >
          Je suis élève
        </Link>
        <Link
          href="/connexion"
          className="rounded-md border border-neutral-300 px-4 py-3 text-center font-medium hover:bg-neutral-50"
        >
          Je suis enseignant·e
        </Link>
      </div>
    </main>
  );
}

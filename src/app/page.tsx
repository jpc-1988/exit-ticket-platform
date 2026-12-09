import Link from "next/link";
import { Wordmark } from "@/components/wordmark";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-5">
      <div>
        <h1>
          <Wordmark />
        </h1>
        <p className="mt-2 text-neutral-600">
          Vérifier en fin de cours ce qui a été compris, et aider ceux qui en ont besoin.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <Link
          href="/eleve/connexion"
          className="rounded-2xl bg-blue-700 px-4 py-4 text-center text-lg font-semibold text-white hover:bg-blue-800"
        >
          Je suis élève
        </Link>
        <Link
          href="/connexion"
          className="rounded-2xl border-[1.5px] border-neutral-300 bg-white px-4 py-4 text-center text-lg font-medium hover:border-neutral-400"
        >
          Je suis enseignant·e
        </Link>
      </div>
      <Link href="/transparence" className="text-center text-sm text-neutral-600 underline underline-offset-2 hover:text-neutral-900">
        Comment l&apos;IA et les données sont utilisées
      </Link>
    </main>
  );
}

import Link from "next/link";
import { Wordmark } from "@/components/wordmark";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-10 px-5 py-10 sm:ml-[max(1.25rem,calc((100vw-64rem)/2))] sm:py-14">
      <div>
        <h1>
          <Wordmark />
        </h1>
        <p className="mt-12 text-[17px] text-neutral-700">
          Vérifier en fin de cours ce qui a été compris, et aider ceux qui en ont besoin.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <Link
          href="/eleve/connexion"
          className="bg-blue-700 px-4 py-4 text-center text-lg font-bold text-white shadow-[0_3px_0_var(--color-blue-900)] hover:bg-blue-800 active:translate-y-[2px] active:shadow-none"
        >
          Je suis élève
        </Link>
        <Link
          href="/connexion"
          className="border-2 border-ink bg-white px-4 py-4 text-center text-lg font-semibold hover:bg-wash"
        >
          Je suis enseignant·e
        </Link>
      </div>
      <Link href="/transparence" className="text-sm text-blue-700 underline underline-offset-2 hover:text-blue-900">
        Comment l&apos;IA et les données sont utilisées
      </Link>
    </main>
  );
}

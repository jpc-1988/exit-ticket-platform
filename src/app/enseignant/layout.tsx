import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-neutral-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
          <Link href="/enseignant" className="text-[17px] font-semibold tracking-tight">
            Exit Ticket
          </Link>
          <Link href="/enseignant" className="text-sm text-neutral-600 hover:text-neutral-900">
            Mes niveaux et classes
          </Link>
          <div className="ml-auto">
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

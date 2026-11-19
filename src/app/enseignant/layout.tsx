import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="border-b border-neutral-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/enseignant" className="font-semibold">
            Exit Ticket
          </Link>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

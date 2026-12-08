import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { requireSpecialist } from "@/lib/teacher";

export default async function SpecialistLayout({ children }: { children: React.ReactNode }) {
  const { t, lang } = await requireSpecialist();
  return (
    <div lang={lang} className="min-h-screen">
      <header className="border-b border-neutral-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3 sm:px-6">
          <Link href="/specialiste" className="text-[17px] font-semibold tracking-tight">
            Exit Ticket
          </Link>
          <Link href="/specialiste" className="text-sm text-neutral-600 hover:text-neutral-900">
            {t.specialist.title}
          </Link>
          <div className="ml-auto">
            <SignOutButton label={t.auth.signOut} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

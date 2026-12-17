import { StaffHeader } from "@/components/staff-header";
import { SignOutButton } from "@/components/sign-out-button";
import { Notice } from "@/components/ui";
import { monthlyBudget } from "@/lib/ai/budget";
import { localeOf } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const { t, lang, demo, supabase, user } = await requireTeacher();
  // The shared demo login says what it is on every page (docs/demo-account.md).
  const limit = demo ? (await monthlyBudget(supabase, user.id)).limit : 0;
  return (
    <div lang={lang} className="min-h-screen">
      <StaffHeader home="/enseignant" nav={[{ href: "/enseignant", label: t.nav.levelsAndClasses }]} signOut={<SignOutButton label={t.auth.signOut} onInk />} />
      <main className="mx-auto max-w-6xl px-4 py-10 text-[15px] sm:px-6 print:max-w-none print:p-0">
        {demo && (
          <div className="mb-8 print:hidden">
            <Notice tone="info">{t.demo.banner(limit.toLocaleString(localeOf(lang), { style: "currency", currency: "USD", maximumFractionDigits: 0 }))}</Notice>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}

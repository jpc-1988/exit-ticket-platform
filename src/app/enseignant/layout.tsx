import { StaffHeader } from "@/components/staff-header";
import { SignOutButton } from "@/components/sign-out-button";
import { requireTeacher } from "@/lib/teacher";

export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const { t, lang } = await requireTeacher();
  return (
    <div lang={lang} className="min-h-screen">
      <StaffHeader home="/enseignant" nav={[{ href: "/enseignant", label: t.nav.levelsAndClasses }]} signOut={<SignOutButton label={t.auth.signOut} onInk />} />
      <main className="mx-auto max-w-6xl px-4 py-10 text-[15px] sm:px-6 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}

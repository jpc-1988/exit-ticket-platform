import { NavLink } from "@/components/nav-link";
import { Wordmark } from "@/components/wordmark";

/** Teacher and specialist header: an ink bar, then a thin accent strip. */
export function StaffHeader({ home, nav, signOut }: { home: string; nav: { href: string; label: string }[]; signOut: React.ReactNode }) {
  return (
    <header className="print:hidden">
      <div className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-6">
          <Wordmark href={home} onInk />
          {nav.map((n) => (
            <NavLink key={n.href} href={n.href}>
              {n.label}
            </NavLink>
          ))}
          <div className="ml-auto">{signOut}</div>
        </div>
      </div>
      <div className="h-1.5 bg-blue-700" />
    </header>
  );
}

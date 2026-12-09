"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Header link on the ink bar; the current page is underlined. */
export function NavLink({ href, children, exact = false }: { href: string; children: React.ReactNode; exact?: boolean }) {
  const path = usePathname();
  const current = exact ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`text-sm hover:text-white ${current ? "text-white underline decoration-2 underline-offset-[6px]" : "text-white/80"}`}
    >
      {children}
    </Link>
  );
}

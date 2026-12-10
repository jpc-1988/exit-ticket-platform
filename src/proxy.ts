import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LANG_COOKIE, PUBLIC_LANG_PAGES } from "@/lib/i18n/home";

/**
 * Refreshes the Supabase session on every request and keeps each role in its
 * own space: staff (teachers, learning specialist) under /enseignant and
 * /specialiste, students under /eleve.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  // Students vs staff only: whether a staff member is a teacher or the learning
  // specialist is read from the database by each page (requireTeacher / requireSpecialist).
  const role = user?.app_metadata?.role === "student" ? "student" : user ? "staff" : null;
  const home = { student: "/eleve", staff: "/enseignant" } as const;

  const redirect = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const res = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  const staffOnly = path.startsWith("/enseignant") || path.startsWith("/specialiste") || path.startsWith("/projection");
  if (staffOnly && role !== "staff") {
    return redirect(role ? home[role] : "/connexion");
  }
  if (path.startsWith("/eleve") && path !== "/eleve/connexion" && role !== "student") {
    return redirect(role ? home[role] : "/eleve/connexion");
  }
  if (path === "/connexion" && role) {
    return redirect(home[role]);
  }
  if (path === "/eleve/connexion" && role === "student") {
    return redirect("/eleve");
  }

  // Remember the language picked on the public pages, for the next visit on this device.
  const lang = request.nextUrl.searchParams.get("lang");
  if (PUBLIC_LANG_PAGES.includes(path) && (lang === "fr" || lang === "en" || lang === "es")) {
    response.cookies.set(LANG_COOKIE, lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};

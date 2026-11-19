import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session on every request and keeps each role in its
 * own space: teachers under /enseignant, students under /eleve.
 */
export async function middleware(request: NextRequest) {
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
  const role = user?.app_metadata?.role === "student" ? "student" : user ? "teacher" : null;

  const redirect = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const res = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (path.startsWith("/enseignant") && role !== "teacher") {
    return redirect(role === "student" ? "/eleve" : "/connexion");
  }
  if (path.startsWith("/eleve") && path !== "/eleve/connexion" && role !== "student") {
    return redirect(role === "teacher" ? "/enseignant" : "/eleve/connexion");
  }
  if (path === "/connexion" && role) {
    return redirect(role === "student" ? "/eleve" : "/enseignant");
  }
  if (path === "/eleve/connexion" && role === "student") {
    return redirect("/eleve");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};

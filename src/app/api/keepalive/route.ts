import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

/**
 * One anonymous database read, called every few days by
 * .github/workflows/keepalive.yml so the free Supabase plan does not pause the
 * project during school breaks (a reviewer opening the demo would find it down).
 * Row-level security returns no rows to an anonymous caller: nothing is exposed.
 */
export async function GET() {
  const db = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { error } = await db.from("courses").select("id", { head: true, count: "exact" });
  return Response.json({ ok: !error }, { status: error ? 503 : 200 });
}

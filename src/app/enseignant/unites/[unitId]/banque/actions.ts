"use server";

import { revalidatePath } from "next/cache";
import { loadBank } from "@/lib/bank";
import { requireTeacher } from "@/lib/teacher";

/**
 * Hide a question from the bank for good (or show it again). Set on every
 * copy of the question (same text, any class or year), so it never comes back
 * through a copy. Re-read on the server: the browser only names the question.
 */
export async function setBankHidden(unitId: string, key: string, hidden: boolean): Promise<{ ok: boolean; error?: string }> {
  const { supabase, user, t } = await requireTeacher();
  const groups = await loadBank(supabase, unitId, user.id).catch(() => []);
  const g = groups.find((x) => x.key === key);
  if (!g) return { ok: false, error: t.bank.hideFailed };
  const { error } = await supabase
    .from("items")
    .update({ bank_hidden: hidden })
    .in("id", g.copies.map((c) => c.item.id));
  if (error) return { ok: false, error: t.bank.hideFailed };
  revalidatePath(`/enseignant/unites/${unitId}/banque`);
  return { ok: true };
}

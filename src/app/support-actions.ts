"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SUPPORT_ACTIONS } from "@/lib/support";
import { requireStaff } from "@/lib/teacher";

/*
 * Follow-up of a student by the class teacher and the learning specialist.
 * RLS (private.cares_for) limits every write to students one of them is
 * responsible for. Nothing here is sent to a model.
 */

const id = z.uuid();

function refresh() {
  revalidatePath("/enseignant", "layout");
  revalidatePath("/specialiste", "layout");
}

/** Status of the case (new → seen → following → closed). Set by the specialist. */
export async function setSupportStatus(studentId: string, status: string) {
  const parsed = z.object({ studentId: id, status: z.enum(["new", "seen", "following", "closed"]) }).safeParse({ studentId, status });
  if (!parsed.success) return;
  const { supabase, user, role } = await requireStaff();
  if (role !== "specialist") return;
  await supabase
    .from("support_status")
    .upsert({ student_id: parsed.data.studentId, status: parsed.data.status, updated_by: user.id, updated_at: new Date().toISOString() });
  refresh();
}

/**
 * A note, a teacher's referral to the specialist ("I'm worried about…"), or,
 * when an action is chosen, what was done for the student (teacher or specialist).
 */
export async function addSupportNote(studentId: string, kind: "note" | "referral", formData: FormData) {
  const body = String(formData.get("body") ?? "").trim().slice(0, 2000);
  if (!id.safeParse(studentId).success) return;
  const action = z.enum(SUPPORT_ACTIONS).safeParse(formData.get("action"));
  const { supabase, user, role, t } = await requireStaff();
  if (kind === "note" && action.success) {
    // An action may come without words: its type is the record.
    await supabase
      .from("support_notes")
      .insert({ student_id: studentId, author_id: user.id, kind: "action", action: action.data, body: body || t.support.actions[action.data] });
    refresh();
    return;
  }
  // A referral may come without words: the signal itself is the message.
  const text = body || (kind === "referral" ? t.support.referredNoText : "");
  if (!text) return;
  await supabase.from("support_notes").insert({ student_id: studentId, author_id: user.id, kind: role === "teacher" ? kind : "note", body: text });
  refresh();
}

export async function deleteSupportNote(noteId: string) {
  if (!id.safeParse(noteId).success) return;
  const { supabase } = await requireStaff();
  await supabase.from("support_notes").delete().eq("id", noteId);
  refresh();
}

/** Extra time on quizzes and the read-aloud button, applied to the student's next screens. */
export async function setAccommodations(studentId: string, formData: FormData) {
  const parsed = z
    .object({ studentId: id, extra: z.coerce.number().pipe(z.union([z.literal(0), z.literal(25), z.literal(50), z.literal(100)])) })
    .safeParse({ studentId, extra: formData.get("extra_time_pct") ?? 0 });
  if (!parsed.success) return;
  const { supabase, user } = await requireStaff();
  await supabase.from("accommodations").upsert({
    student_id: parsed.data.studentId,
    extra_time_pct: parsed.data.extra,
    read_aloud: formData.get("read_aloud") === "on",
    updated_by: user.id,
    updated_at: new Date().toISOString(),
  });
  refresh();
}

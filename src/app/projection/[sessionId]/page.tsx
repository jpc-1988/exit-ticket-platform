import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { uiLanguage } from "@/lib/i18n/languages";
import { requireTeacher } from "@/lib/teacher";
import { ProjectionView } from "./projection-view";

export const metadata = { title: "Projection · Exit Ticket" };
export const dynamic = "force-dynamic";

/**
 * Screen for the classroom projector: join code, class code, login address
 * and how many students are in / done. No names, no results.
 */
export default async function ProjectionPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase } = await requireTeacher();
  const { data: session } = await supabase
    .from("sessions")
    .select("id, status, join_code, duration_seconds, section:sections(name, class_code, language)")
    .eq("id", sessionId)
    .maybeSingle();
  if (!session?.section) notFound();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";

  return (
    <ProjectionView
      sessionId={session.id}
      joinCode={session.join_code}
      className={session.section.name}
      classCode={session.section.class_code}
      loginUrl={`${host}/eleve/connexion${uiLanguage(session.section.language) === "fr" ? "" : `?lang=${uiLanguage(session.section.language)}`}`}
      minutes={Math.round(session.duration_seconds / 60)}
      lang={session.section.language}
    />
  );
}

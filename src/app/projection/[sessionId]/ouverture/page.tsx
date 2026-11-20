import { notFound } from "next/navigation";
import type { Brief } from "@/lib/brief";
import { isRtl } from "@/lib/i18n/languages";
import { requireTeacher } from "@/lib/teacher";
import { OpeningSlides, type OpeningSlide } from "./opening-slides";

export const metadata = { title: "Ouverture du cours · Exit Ticket" };
export const dynamic = "force-dynamic";

/**
 * « Pour ouvrir le prochain cours » as slides for the projector: one slide
 * per point, the question for the students in big type, the lesson slides
 * to go back to. Printable as a PDF (one landscape page per slide).
 */
export default async function OpeningPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase } = await requireTeacher();
  const { data: session } = await supabase
    .from("sessions")
    .select("id, brief, settings, section:sections(name, language)")
    .eq("id", sessionId)
    .maybeSingle();
  const brief = session?.brief as Brief | null;
  if (!session?.section || !brief?.reprendre.length) notFound();

  const lang = (session.settings as { language?: string } | null)?.language ?? session.section.language;
  const slides: OpeningSlide[] = brief.reprendre.map((r) => ({
    point: r.point,
    prompt: r.student_prompt?.trim() || quotedQuestion(r.activity) || r.activity,
    slides: r.slides,
  }));

  return <OpeningSlides className={session.section.name} lang={lang} rtl={isRtl(lang)} slides={slides} />;
}

/** Briefs written before student_prompt existed: the question put to students is in « … ». */
function quotedQuestion(activity: string) {
  const quotes = [...activity.matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1]);
  return quotes.find((q) => q.includes("?")) ?? null;
}

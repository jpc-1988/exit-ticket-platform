import { notFound } from "next/navigation";
import type { Brief } from "@/lib/brief";
import { isRtl } from "@/lib/i18n/languages";
import { studentDict } from "@/lib/i18n/student";
import { requireTeacher } from "@/lib/teacher";
import { OpeningSlides, type OpeningSlide } from "./opening-slides";

export async function generateMetadata() {
  const { t } = await requireTeacher();
  return { title: `${t.opening.pageTitle} · Exit Ticket` };
}
export const dynamic = "force-dynamic";

/**
 * « Pour ouvrir le prochain cours » as slides for the projector: one slide
 * per point, the question for the students in big type, the lesson slides
 * to go back to. Printable as a PDF (one landscape page per slide).
 */
export default async function OpeningPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const { supabase, t } = await requireTeacher();
  const { data: session } = await supabase
    .from("sessions")
    .select("id, brief, settings, section:sections(name, language)")
    .eq("id", sessionId)
    .maybeSingle();
  const brief = session?.brief as Brief | null;
  if (!session?.section || !brief?.reprendre.length) notFound();

  const lang = (session.settings as { language?: string } | null)?.language ?? session.section.language;
  const st = studentDict(lang);
  const slides: OpeningSlide[] = brief.reprendre.map((r) => ({
    point: r.point,
    prompt: r.student_prompt?.trim() || quotedQuestion(r.activity) || r.activity,
    ref: r.slides.length ? st.slideRef(r.slides) : "",
  }));

  return (
    <OpeningSlides
      className={session.section.name}
      lang={lang}
      rtl={isRtl(lang)}
      slides={slides}
      labels={{ fullscreen: t.opening.fullscreen, pdf: t.opening.pdf, pptx: t.opening.pptx }}
      fileName={`${t.opening.pageTitle} ${session.section.name}`}
    />
  );
}

/** Briefs written before student_prompt existed: the question put to students is in « … ». */
function quotedQuestion(activity: string) {
  const quotes = [...activity.matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1]);
  return quotes.find((q) => q.includes("?")) ?? null;
}

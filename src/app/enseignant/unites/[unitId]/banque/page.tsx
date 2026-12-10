import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumb, Section, TAG_CLASS, TAG_TONE } from "@/components/ui";
import { loadBank } from "@/lib/bank";
import { bankLanguages, MIN_ANSWERS, pickBankLanguage, type BankGroup } from "@/lib/bank-core";
import { languageName } from "@/lib/i18n/languages";
import type { TeacherDict } from "@/lib/i18n/teacher";
import { requireTeacher } from "@/lib/teacher";
import { HideButton } from "./hide-button";

export const dynamic = "force-dynamic";

/**
 * The unit's question bank: every question of its quizzes (all classes, all
 * years), with its answers and why it can or cannot be reused. Rules in code
 * (lib/bank-core.ts); the teacher reviews nothing, and can hide a question.
 */
export default async function BankPage({
  params,
  searchParams,
}: {
  params: Promise<{ unitId: string }>;
  searchParams: Promise<{ langue?: string }>;
}) {
  const { unitId } = await params;
  const { langue } = await searchParams;
  const { supabase, user, t: all, lang } = await requireTeacher();
  const t = all.bank;
  const { data: unit } = await supabase.from("units").select("id, title, course:courses(id, name)").eq("id", unitId).maybeSingle();
  if (!unit || !unit.course) notFound();

  const { data: classes } = await supabase.from("sections").select("language").eq("course_id", unit.course.id);

  const bank = await loadBank(supabase, unitId, user.id);
  // One language at a time: a question is only reused in a quiz of its own language.
  const languages = bankLanguages(bank);
  const shown = pickBankLanguage(languages, langue, (classes ?? []).map((c) => c.language));
  const groups = bank
    .filter((g) => g.session.language === shown)
    .sort((a, b) => firstSlide(a) - firstSlide(b) || a.item.prompt.localeCompare(b.item.prompt));
  const visible = groups.filter((g) => !g.quality.includes("hidden"));
  const hidden = groups.filter((g) => g.quality.includes("hidden"));
  const reusable = visible.filter((g) => !g.quality.length).length;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      <div>
        <Breadcrumb
          items={[
            { href: "/enseignant", label: all.nav.myLevels },
            { href: `/enseignant/cours/${unit.course.id}`, label: unit.course.name },
            { href: `/enseignant/unites/${unit.id}`, label: unit.title },
            { label: t.link },
          ]}
        />
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">{t.title(unit.title)}</h1>
        <p className="mt-2 text-sm text-neutral-600">{t.intro}</p>
      </div>

      <Section title={groups.length ? t.counts(groups.length, reusable, hidden.length) : undefined}>
        {languages.length > 1 && (
          <p className="-mt-2 mb-4 text-sm text-neutral-600">
            {t.languages}{" "}
            {languages.map((l, k) => (
              <span key={l.code}>
                {k > 0 && " · "}
                {l.code === shown ? (
                  <strong className="text-neutral-900">{t.language(languageName(l.code), l.count)}</strong>
                ) : (
                  <Link href={`/enseignant/unites/${unit.id}/banque?langue=${l.code}`} className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
                    {t.language(languageName(l.code), l.count)}
                  </Link>
                )}
              </span>
            ))}
          </p>
        )}
        {visible.length ? (
          <ul className="flex flex-col divide-y divide-neutral-200">
            {visible.map((g) => (
              <Row key={g.key} g={g} unitId={unit.id} lang={lang} all={all} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-600">{t.empty}</p>
        )}
      </Section>

      {hidden.length > 0 && (
        <details className="border-t-[3px] border-ink pt-3">
          <summary className="cursor-pointer text-xl font-bold">{t.hiddenTitle(hidden.length)}</summary>
          <ul className="mt-3 flex flex-col divide-y divide-neutral-200">
            {hidden.map((g) => (
              <Row key={g.key} g={g} unitId={unit.id} lang={lang} all={all} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const firstSlide = (g: BankGroup) => (g.item.source_slides.length ? Math.min(...g.item.source_slides) : g.session.slide_from);

function Row({ g, unitId, lang, all }: { g: BankGroup; unitId: string; lang: string; all: TeacherDict }) {
  const t = all.bank;
  const it = g.item;
  const slides = it.source_slides.length ? all.common.slideList([...it.source_slides].sort((a, b) => a - b)) : all.common.slideRange(g.session.slide_from, g.session.slide_to);
  const reasons = g.quality.filter((q) => q !== "hidden");
  return (
    <li className="flex items-start justify-between gap-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium text-neutral-900">{it.prompt}</p>
        {it.type === "mcq" ? (
          <ol className="mt-1 flex flex-col gap-0.5 text-neutral-600">
            {(it.options ?? []).map((o, k) => (
              <li key={k} className={k === it.correct_option ? "text-green-800" : undefined}>
                {k === it.correct_option ? "✓ " : "· "}
                {o}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-neutral-600">
            <span className="text-neutral-500">{t.short}. {t.expected} </span>
            {(it.rubric as { expected?: string } | null)?.expected}
          </p>
        )}
        <p className="mt-1.5 text-[13px] text-neutral-500">
          {[slides, g.pCorrect !== null && g.answered ? t.success(Math.round(g.pCorrect * 100), g.answered) : null, t.uses(g.uses)].filter(Boolean).join(" · ")}
        </p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {reasons.length ? (
            reasons.map((r) => (
              <li key={r} className={`${TAG_CLASS} ${TAG_TONE.amber}`}>
                {r === "few_answers" ? t.reasons.few_answers(g.answered, MIN_ANSWERS) : t.reasons[r]}
              </li>
            ))
          ) : (
            <li className={`${TAG_CLASS} ${TAG_TONE.green}`}>{t.reusable}</li>
          )}
        </ul>
      </div>
      <HideButton unitId={unitId} groupKey={g.key} hidden={g.quality.includes("hidden")} lang={lang} />
    </li>
  );
}

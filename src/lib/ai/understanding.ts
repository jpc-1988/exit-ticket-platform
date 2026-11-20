import "server-only";
import { z } from "zod";
import { languageForPrompt } from "@/lib/i18n/languages";
import { generateObject } from "./client";
import type { LessonContext } from "./lesson-context";
import { MODELS } from "./models";

export const MAX_UNDERSTANDING_SLIDES = 25;

const schema = z.object({
  slides: z.array(
    z.object({
      number: z.number().int(),
      summary: z.string().describe("What the slide teaches, 1–2 sentences, teacher's language."),
      visuals: z
        .string()
        .describe("What the images, maps, charts or documents on the slide show, and what can be read in them. Teacher's language. Empty string if none."),
      key_ideas: z.array(z.string()).describe("Ideas a student should take away, teacher's language."),
    }),
  ),
  lesson_objectives: z.array(z.string()).describe("2–4 objectives this group of slides seems to pursue, teacher's language."),
});

export type Understanding = z.infer<typeof schema>;

/** Lets the teacher verify how the model reads their slides, images included. */
export async function describeSlides(ctx: LessonContext, teacherLanguage = "fr") {
  const { data, usage } = await generateObject({
    model: MODELS.design,
    system: `You help a Humanities teacher check how an AI reads their slides before it writes quizzes from them.
For each slide covered, describe what it teaches and, separately, what its images, maps, charts and documents actually show (read any text inside images). Use the teacher's notes to understand intent. Be concrete and faithful: if something is unreadable or ambiguous, say so instead of guessing. Answer in ${languageForPrompt(teacherLanguage)}.`,
    content: [...ctx.blocks, { type: "text", text: `Describe slides ${ctx.from} to ${ctx.to}.` }],
    schema,
    toolName: "save_description",
    toolDescription: "Save the description of the slides.",
    maxTokens: 12000,
  });
  return { understanding: data, usage };
}

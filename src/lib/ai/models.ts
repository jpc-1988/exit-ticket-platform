import "server-only";

/**
 * Model per task (spec §8). Code-only steps (MCQ scoring, item analysis,
 * tiering) use no model at all. Override any entry with an env variable.
 */
export const MODELS = {
  /** Quiz design, exercise design, teacher report. */
  design: process.env.AI_MODEL_DESIGN ?? "claude-sonnet-5-5",
  /** Checker pass and short-answer grading. */
  fast: process.env.AI_MODEL_FAST ?? "claude-haiku-5-5",
  /** Used when a step keeps failing with the usual model (quiz preparation). */
  fallback: process.env.AI_MODEL_FALLBACK ?? "claude-opus-5-5",
} as const;

export type ModelRole = keyof typeof MODELS;

import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODELS } from "./models";

let client: Anthropic | null = null;

export function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ maxRetries: 4, timeout: 240_000 });
  return client;
}

export type Usage = {
  model: string;
  input: number;
  output: number;
  ms: number;
  /** Prompt-cache tokens (billed at 1.25× to write, 0.1× to read). */
  cacheWrite?: number;
  cacheRead?: number;
};

/**
 * Mark the end of a shared prefix (e.g. the lesson's PDF pages and text) as
 * cacheable, so several calls on the same lesson pay for it about once.
 */
export function cacheable(blocks: Anthropic.Messages.ContentBlockParam[]): Anthropic.Messages.ContentBlockParam[] {
  if (!blocks.length) return blocks;
  const last = blocks[blocks.length - 1];
  return [...blocks.slice(0, -1), { ...last, cache_control: { type: "ephemeral" } } as Anthropic.Messages.ContentBlockParam];
}

/**
 * Output budget for a quiz-like answer. A fully specified item (4 options,
 * a misconception per wrong option, rubric, explanation) runs ~1,000 tokens,
 * more in some languages. Kept under ~20k so non-streaming requests stay allowed.
 */
export function itemBudget(items: number) {
  return Math.min(20_000, 3_000 + 1_600 * Math.max(1, items));
}

/** The model hit max_tokens. Carries the usage, which is billed all the same. */
export class TruncatedError extends Error {
  constructor(
    public usage: Usage,
    /** End of the cut-off answer, kept for diagnosis. */
    public tail = "",
  ) {
    super("Réponse de l'IA tronquée (limite de longueur atteinte). Réessayez.");
  }
}

/**
 * Ask a model for one JSON object matching a zod schema, using the API's
 * structured outputs (output_config.format). The schema constrains the
 * model's output; zod then validates it (and enforces anything the API's
 * schema subset cannot express).
 */
export async function generateObject<T extends z.ZodType>({
  model,
  system,
  content,
  schema,
  maxTokens = 16000,
  timeoutMs,
  maxRetries,
}: {
  model: string;
  system: string;
  content: Anthropic.Messages.ContentBlockParam[];
  schema: T;
  /** Kept for call-site readability; not sent. */
  toolName?: string;
  toolDescription?: string;
  maxTokens?: number;
  /** Per-call limits (default: the client's). Short calls in a resumable pipeline fail fast and are retried by it. */
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<{ data: z.infer<T>; usage: Usage }> {
  const started = Date.now();
  // AI_EFFORT_<ROLE> (low | medium | high): reasoning effort for that model role; unset = the model's default.
  const effort = effortFor(model);
  const response = await anthropic().messages.create({
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content }],
    output_config: { format: { type: "json_schema", schema: apiSchema(schema) }, ...(effort ? { effort } : {}) },
  }, { ...(timeoutMs ? { timeout: timeoutMs } : {}), ...(maxRetries !== undefined ? { maxRetries } : {}) });

  if (response.stop_reason === "max_tokens") {
    const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    throw new TruncatedError(usageOf(response, model, started), text.slice(-2_000));
  }
  if (response.stop_reason === "refusal") {
    throw new Error("L'IA a refusé de répondre pour ce contenu.");
  }
  const text = response.content
    .filter((b): b is Anthropic.Messages.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("Réponse de l'IA illisible (JSON invalide).");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      `Réponse de l'IA non conforme : ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  }
  return { data: parsed.data, usage: usageOf(response, model, started) };
}

function effortFor(model: string): "low" | "medium" | "high" | undefined {
  const role = model === MODELS.design ? "DESIGN" : model === MODELS.fast ? "FAST" : null;
  const v = role ? process.env[`AI_EFFORT_${role}`] : undefined;
  return v === "low" || v === "medium" || v === "high" ? v : undefined;
}

function usageOf(response: Anthropic.Messages.Message, model: string, started: number): Usage {
  return {
    model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    ms: Date.now() - started,
    cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
  };
}

// Keywords the structured-output schema subset does not accept. zod still
// enforces them after parsing.
const UNSUPPORTED = new Set(["$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems", "multipleOf"]);

function strip(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strip);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) if (!UNSUPPORTED.has(k)) out[k] = strip(v);
    return out;
  }
  return node;
}

function apiSchema(schema: z.ZodType): Record<string, unknown> {
  return strip(z.toJSONSchema(schema, { target: "draft-7" })) as Record<string, unknown>;
}

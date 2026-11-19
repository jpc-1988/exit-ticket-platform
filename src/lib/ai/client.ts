import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

let client: Anthropic | null = null;

export function anthropic() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ maxRetries: 2, timeout: 240_000 });
  return client;
}

export type Usage = { model: string; input: number; output: number; ms: number };

/**
 * Ask a model for one structured object: the model must call a single tool
 * whose input is the object; the result is validated with zod.
 */
export async function generateObject<T extends z.ZodType>({
  model,
  system,
  content,
  schema,
  toolName,
  toolDescription,
  maxTokens = 8000,
}: {
  model: string;
  system: string;
  content: Anthropic.Messages.ContentBlockParam[];
  schema: T;
  toolName: string;
  toolDescription: string;
  maxTokens?: number;
}): Promise<{ data: z.infer<T>; usage: Usage }> {
  const started = Date.now();
  const response = await anthropic().messages.create({
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content }],
    tools: [
      {
        name: toolName,
        description: toolDescription,
        input_schema: toolSchema(schema),
      },
    ],
    tool_choice: { type: "tool", name: toolName },
  });

  const block = response.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") {
    throw new Error(`Model returned no structured output (stop: ${response.stop_reason}).`);
  }
  const parsed = schema.safeParse(block.input);
  if (!parsed.success) {
    throw new Error(`Model output failed validation: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return {
    data: parsed.data,
    usage: {
      model,
      input: response.usage.input_tokens,
      output: response.usage.output_tokens,
      ms: Date.now() - started,
    },
  };
}

function toolSchema(schema: z.ZodType): Anthropic.Messages.Tool.InputSchema {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  void _ignored;
  return json as Anthropic.Messages.Tool.InputSchema;
}

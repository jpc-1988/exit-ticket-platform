import type { Usage } from "./client";

// USD per million tokens (input, output). Update when prices change.
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

export function estimateCostUsd(usage: Usage[]) {
  return usage.reduce((sum, u) => {
    const [i, o] = PRICES[u.model] ?? [4, 20];
    const cached = (u.cacheWrite ?? 0) * i * 1.25 + (u.cacheRead ?? 0) * i * 0.1;
    return sum + (u.input * i + u.output * o + cached) / 1_000_000;
  }, 0);
}

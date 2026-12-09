import type { Usage } from "./client";

// USD per million tokens: input, output, cache read. Cache writes (5-minute TTL) cost 1.25 × input.
// Update when prices change.
const PRICES: Record<string, [number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
};

export function estimateCostUsd(usage: Usage[]) {
  return usage.reduce((sum, u) => {
    const [i, o, r] = PRICES[u.model] ?? [4, 20, 0.4];
    const cached = (u.cacheWrite ?? 0) * i * 1.25 + (u.cacheRead ?? 0) * r;
    return sum + (u.input * i + u.output * o + cached) / 1_000_000;
  }, 0);
}

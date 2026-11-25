// Approximate list prices in USD per million tokens, input/output. Keep this
// table updated as providers change pricing — it only affects the printed
// cost estimate, never what's actually billed by the provider.
const RATES_PER_MILLION_TOKENS: Record<string, { input: number; output: number }> = {
  'claude-opus-4-8': { input: 15, output: 75 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'claude-haiku-4-5': { input: 1, output: 5 },
};

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const rate = RATES_PER_MILLION_TOKENS[model];
  if (!rate) return null;
  return (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
}

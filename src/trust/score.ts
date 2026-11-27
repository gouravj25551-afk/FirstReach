import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { SignalResult, SignalType } from './signals.js';

export const WeightsSchema = z.record(z.string(), z.number().nonnegative());
export type Weights = z.infer<typeof WeightsSchema>;

export async function loadWeights(filePath = 'trust-weights.json'): Promise<Weights> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    throw new Error(`Could not read trust weights file at "${filePath}".`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new Error(`"${filePath}" is not valid JSON: ${(cause as Error).message}`);
  }

  const result = WeightsSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`Invalid trust weights in "${filePath}": ${result.error.message}`);
  }
  return result.data;
}

export interface ScoreBreakdownItem {
  signalType: SignalType;
  weight: number;
  status: SignalResult['status'];
  detail: string;
  sourceUrl: string | null;
  /** Only "found"/"not_found" signals move the score — unknown/skipped/manual don't count for or against it. */
  countedTowardScore: boolean;
}

export interface TrustScoreResult {
  /** null means "unknown" — no signal was ever actually determined one way or the other. Never show this as 0. */
  score: number | null;
  breakdown: ScoreBreakdownItem[];
}

/**
 * Hard rule: a company with no checkable signals gets "unknown", not a low
 * score. The score is the percentage of *checkable* weight that came back
 * "found" — signals that are unknown/skipped/manual-only are excluded from
 * both sides of that fraction, not treated as zero.
 */
export function computeTrustScore(signals: SignalResult[], weights: Weights): TrustScoreResult {
  let numerator = 0;
  let denominator = 0;
  const breakdown: ScoreBreakdownItem[] = [];

  for (const signal of signals) {
    const weight = weights[signal.signalType] ?? 0;
    const countedTowardScore = signal.status === 'found' || signal.status === 'not_found';

    if (countedTowardScore) {
      denominator += weight;
      if (signal.status === 'found') numerator += weight;
    }

    breakdown.push({
      signalType: signal.signalType,
      weight,
      status: signal.status,
      detail: signal.detail,
      sourceUrl: signal.sourceUrl,
      countedTowardScore,
    });
  }

  const score = denominator > 0 ? Math.round((numerator / denominator) * 100) : null;
  return { score, breakdown };
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeTrustScore, loadWeights } from '../../src/trust/score.js';
import type { SignalResult } from '../../src/trust/signals.js';

const WEIGHTS = { website_https: 20, dpiit: 20, funding: 30, yc_presence: 30 };

function signal(overrides: Partial<SignalResult>): SignalResult {
  return {
    signalType: 'website_https',
    status: 'found',
    detail: 'ok',
    sourceUrl: null,
    ...overrides,
  };
}

describe('computeTrustScore', () => {
  it('scores 100 when every checkable signal is found', () => {
    const result = computeTrustScore(
      [
        signal({ signalType: 'website_https', status: 'found' }),
        signal({ signalType: 'funding', status: 'found' }),
        signal({ signalType: 'yc_presence', status: 'found' }),
      ],
      WEIGHTS,
    );
    expect(result.score).toBe(100);
  });

  it('scores 0 when every checkable signal is not_found', () => {
    const result = computeTrustScore(
      [
        signal({ signalType: 'website_https', status: 'not_found' }),
        signal({ signalType: 'funding', status: 'not_found' }),
      ],
      WEIGHTS,
    );
    expect(result.score).toBe(0);
  });

  it('is a weighted percentage of only the checkable signals', () => {
    // website_https(20) found, funding(30) not_found, yc_presence(30) found -> 50/80 = 62.5 -> 63
    const result = computeTrustScore(
      [
        signal({ signalType: 'website_https', status: 'found' }),
        signal({ signalType: 'funding', status: 'not_found' }),
        signal({ signalType: 'yc_presence', status: 'found' }),
      ],
      WEIGHTS,
    );
    expect(result.score).toBe(63);
  });

  it('returns null ("unknown"), not a low score, when nothing was actually checkable', () => {
    const result = computeTrustScore(
      [
        signal({ signalType: 'dpiit', status: 'manual_check' }),
        signal({ signalType: 'funding', status: 'skipped_no_key' }),
        signal({ signalType: 'yc_presence', status: 'unknown' }),
      ],
      WEIGHTS,
    );
    expect(result.score).toBeNull();
  });

  it('returns null when given no signals at all', () => {
    expect(computeTrustScore([], WEIGHTS).score).toBeNull();
  });

  it('excludes manual/unknown/skipped signals from the denominator entirely, not as zero', () => {
    // Only website_https(20) is checkable and found -> should be 100, not diluted by the others.
    const result = computeTrustScore(
      [
        signal({ signalType: 'website_https', status: 'found' }),
        signal({ signalType: 'dpiit', status: 'manual_check' }),
        signal({ signalType: 'funding', status: 'skipped_no_key' }),
        signal({ signalType: 'yc_presence', status: 'unknown' }),
      ],
      WEIGHTS,
    );
    expect(result.score).toBe(100);
  });

  it('includes every signal in the breakdown, with countedTowardScore reflecting whether it moved the score', () => {
    const result = computeTrustScore(
      [
        signal({
          signalType: 'website_https',
          status: 'found',
          sourceUrl: 'https://acme.example.com',
        }),
        signal({
          signalType: 'dpiit',
          status: 'manual_check',
          sourceUrl: 'https://www.startupindia.gov.in/',
        }),
      ],
      WEIGHTS,
    );
    expect(result.breakdown).toHaveLength(2);
    expect(result.breakdown[0]).toMatchObject({
      signalType: 'website_https',
      countedTowardScore: true,
    });
    expect(result.breakdown[1]).toMatchObject({ signalType: 'dpiit', countedTowardScore: false });
  });

  it('treats a signal type missing from the weights file as zero weight, not an error', () => {
    const result = computeTrustScore(
      [signal({ signalType: 'website_https', status: 'found' })],
      {},
    );
    expect(result.breakdown[0]?.weight).toBe(0);
    // Zero weight means it contributes nothing to either side of the
    // fraction, so with no other signals the overall score is unknown.
    expect(result.score).toBeNull();
  });
});

describe('loadWeights', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads and validates a real weights file', async () => {
    const weights = await loadWeights('trust-weights.json');
    expect(weights).toMatchObject({ website_https: expect.any(Number) });
  });

  it('throws a clear error when the file does not exist', async () => {
    await expect(loadWeights('/tmp/does-not-exist-trust-weights.json')).rejects.toThrow(
      /Could not read trust weights file/,
    );
  });
});

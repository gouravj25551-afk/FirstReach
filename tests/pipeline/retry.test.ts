import { describe, expect, it, vi } from 'vitest';
import { RetryExhaustedError, withRetry } from '../../src/pipeline/retry.js';

const noSleep = async () => {};

describe('withRetry', () => {
  it('returns the result on the first success, no retries needed', async () => {
    const fn = vi.fn().mockResolvedValue('ok');
    const result = await withRetry('test', fn, { sleep: noSleep });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries after a failure and succeeds on a later attempt', async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error('transient')).mockResolvedValueOnce('ok');

    const result = await withRetry('test', fn, { sleep: noSleep });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws RetryExhaustedError with the attempt count and label after maxAttempts', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('still down'));

    await expect(
      withRetry('fetching https://example.test', fn, { maxAttempts: 3, sleep: noSleep }),
    ).rejects.toThrow(RetryExhaustedError);
    expect(fn).toHaveBeenCalledTimes(3);

    try {
      await withRetry('fetching https://example.test', fn, { maxAttempts: 3, sleep: noSleep });
    } catch (error) {
      expect((error as Error).message).toMatch(/fetching https:\/\/example\.test/);
      expect((error as Error).message).toMatch(/3 attempts/);
      expect((error as Error).message).toMatch(/still down/);
    }
  });

  it('stops retrying immediately when shouldRetry returns false', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('not retryable'));

    await expect(
      withRetry('test', fn, { maxAttempts: 5, sleep: noSleep, shouldRetry: () => false }),
    ).rejects.toThrow(RetryExhaustedError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('waits with exponential backoff between attempts', async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error('one'))
      .mockRejectedValueOnce(new Error('two'))
      .mockResolvedValueOnce('ok');
    const delays: number[] = [];
    const sleep = async (ms: number) => {
      delays.push(ms);
    };

    await withRetry('test', fn, { baseDelayMs: 100, sleep });
    expect(delays).toEqual([100, 200]);
  });
});

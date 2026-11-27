/**
 * A small retry-with-backoff wrapper for search/fetch calls. Not used for
 * AI completions (retrying those has real cost/token implications the
 * caller should decide on explicitly, not get for free).
 */
export interface RetryOptions {
  /** Total attempts, including the first — default 3. */
  maxAttempts?: number;
  /** Delay before the first retry; doubles each attempt after (250ms, 500ms, 1000ms, ...). */
  baseDelayMs?: number;
  /** Return false to stop retrying a particular error immediately — default: always retry. */
  shouldRetry?: (error: unknown) => boolean;
  /** Injectable for tests — never actually waits in test fixtures. */
  sleep?: (ms: number) => Promise<void>;
}

export class RetryExhaustedError extends Error {
  readonly attempts: number;
  readonly cause: unknown;

  constructor(label: string, attempts: number, cause: unknown) {
    const causeMessage = cause instanceof Error ? cause.message : String(cause);
    super(`${label} failed after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${causeMessage}`);
    this.name = 'RetryExhaustedError';
    this.attempts = attempts;
    this.cause = cause;
  }
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn`, retrying on failure with exponential backoff. `label` names
 * what was being attempted (a URL, a query) so the final error is useful
 * on its own, without needing to dig through logs for context.
 */
export async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 250;
  const sleep = options.sleep ?? defaultSleep;
  const shouldRetry = options.shouldRetry ?? (() => true);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts || !shouldRetry(error)) {
        throw new RetryExhaustedError(label, attempt, error);
      }
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
  // Unreachable — the loop always returns or throws — but keeps TS happy
  // about every code path returning/throwing.
  throw new RetryExhaustedError(label, maxAttempts, lastError);
}

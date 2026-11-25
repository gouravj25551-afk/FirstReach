import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

describe('loadEnv', () => {
  it('applies sensible defaults when optional vars are absent', () => {
    const env = loadEnv({});
    expect(env.PORT).toBe(3000);
    expect(env.AI_PROVIDER).toBe('anthropic');
    expect(env.MAX_PAGES_PER_RUN).toBe(25);
    expect(env.MAX_SEARCHES_PER_RUN).toBe(5);
    expect(env.DAILY_SEND_CAP).toBe(20);
  });

  it('honors explicit overrides', () => {
    const env = loadEnv({
      PORT: '4000',
      AI_MODEL: 'claude-opus-4-8',
      MAX_PAGES_PER_RUN: '10',
    });
    expect(env.PORT).toBe(4000);
    expect(env.AI_MODEL).toBe('claude-opus-4-8');
    expect(env.MAX_PAGES_PER_RUN).toBe(10);
  });

  it('rejects an unsupported AI provider', () => {
    expect(() => loadEnv({ AI_PROVIDER: 'not-a-real-provider' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('treats blank optional vars (as left by .env.example) as unset', () => {
    const env = loadEnv({
      AI_MODEL_EXTRACT: '',
      AI_MODEL_DRAFT: '',
      AI_API_KEY: '',
      SMTP_HOST: '',
    });
    expect(env.AI_MODEL_EXTRACT).toBeUndefined();
    expect(env.AI_MODEL_DRAFT).toBeUndefined();
    expect(env.AI_API_KEY).toBeUndefined();
    expect(env.SMTP_HOST).toBeUndefined();
  });
});

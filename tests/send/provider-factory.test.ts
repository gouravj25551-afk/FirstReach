import { describe, expect, it } from 'vitest';
import { createSendProvider } from '../../src/send/provider-factory.js';
import type { Env } from '../../src/config/env.js';

function baseEnv(overrides: Partial<Env> = {}): Env {
  return {
    DRY_RUN: false,
    SEND_PROVIDER: 'smtp',
    SMTP_PORT: 587,
    ...overrides,
  } as Env;
}

describe('createSendProvider', () => {
  it('returns the dry-run provider whenever DRY_RUN=true, regardless of SEND_PROVIDER', () => {
    const provider = createSendProvider(baseEnv({ DRY_RUN: true, SEND_PROVIDER: 'gmail' }));
    expect(provider.name).toBe('dry-run');
  });

  it('builds an SMTP provider when fully configured', () => {
    const provider = createSendProvider(
      baseEnv({
        SEND_PROVIDER: 'smtp',
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'me@example.com',
        SMTP_PASS: 'app-password',
      }),
    );
    expect(provider.name).toBe('smtp');
  });

  it('throws a clear error when SMTP config is incomplete', () => {
    expect(() => createSendProvider(baseEnv({ SEND_PROVIDER: 'smtp' }))).toThrow(/SMTP_HOST/);
  });

  it('builds a Gmail provider when fully configured', () => {
    const provider = createSendProvider(
      baseEnv({
        SEND_PROVIDER: 'gmail',
        GMAIL_CLIENT_ID: 'client-id',
        GMAIL_CLIENT_SECRET: 'client-secret',
        GMAIL_REDIRECT_URI: 'https://localhost/oauth2callback',
        GMAIL_REFRESH_TOKEN: 'refresh-token',
      }),
    );
    expect(provider.name).toBe('gmail');
  });

  it('throws a clear error when Gmail config is incomplete', () => {
    expect(() => createSendProvider(baseEnv({ SEND_PROVIDER: 'gmail' }))).toThrow(
      /GMAIL_CLIENT_ID/,
    );
  });
});

import type { Env } from '../config/env.js';
import { DryRunSendProvider } from './dry-run-provider.js';
import { GmailSendProvider, type GmailConfig } from './gmail-provider.js';
import { SmtpSendProvider } from './smtp-provider.js';
import type { SendProvider } from './types.js';

function requireEnv(value: string | undefined, name: string, provider: 'gmail' | 'smtp'): string {
  if (!value) {
    throw new Error(`${name} is required to send with SEND_PROVIDER=${provider}.`);
  }
  return value;
}

/** Shared by createSendProvider() and reply detection — same creds, two uses. */
export function gmailConfigFromEnv(env: Env): GmailConfig {
  return {
    clientId: requireEnv(env.GMAIL_CLIENT_ID, 'GMAIL_CLIENT_ID', 'gmail'),
    clientSecret: requireEnv(env.GMAIL_CLIENT_SECRET, 'GMAIL_CLIENT_SECRET', 'gmail'),
    redirectUri: requireEnv(env.GMAIL_REDIRECT_URI, 'GMAIL_REDIRECT_URI', 'gmail'),
    refreshToken: requireEnv(env.GMAIL_REFRESH_TOKEN, 'GMAIL_REFRESH_TOKEN', 'gmail'),
  };
}

/**
 * DRY_RUN always wins, regardless of SEND_PROVIDER — it's the one knob that
 * guarantees nothing ever reaches a real inbox.
 */
export function createSendProvider(env: Env): SendProvider {
  if (env.DRY_RUN) return new DryRunSendProvider();

  if (env.SEND_PROVIDER === 'gmail') {
    return new GmailSendProvider(gmailConfigFromEnv(env));
  }

  return new SmtpSendProvider({
    host: requireEnv(env.SMTP_HOST, 'SMTP_HOST', 'smtp'),
    port: env.SMTP_PORT,
    user: requireEnv(env.SMTP_USER, 'SMTP_USER', 'smtp'),
    pass: requireEnv(env.SMTP_PASS, 'SMTP_PASS', 'smtp'),
  });
}

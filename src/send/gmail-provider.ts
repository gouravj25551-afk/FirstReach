import { google, type gmail_v1 } from 'googleapis';
import type { OutgoingEmail, SendProvider, SendResult } from './types.js';

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  refreshToken: string;
}

/** Shared by GmailSendProvider and reply detection — one OAuth2 setup, two uses. */
export function buildGmailClient(config: GmailConfig): gmail_v1.Gmail {
  const auth = new google.auth.OAuth2(config.clientId, config.clientSecret, config.redirectUri);
  auth.setCredentials({ refresh_token: config.refreshToken });
  return google.gmail({ version: 'v1', auth });
}

function encodeBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Minimal RFC 2822 message: plain text, UTF-8. Subject is RFC 2047-encoded
// so non-ASCII subjects survive intact.
function buildRfc2822Message(from: string, to: string, subject: string, text: string): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text,
  ].join('\r\n');
}

export class GmailSendProvider implements SendProvider {
  readonly name = 'gmail';
  private readonly gmail: gmail_v1.Gmail;

  constructor(config: GmailConfig) {
    this.gmail = buildGmailClient(config);
  }

  async send(message: OutgoingEmail): Promise<SendResult> {
    const raw = encodeBase64Url(
      buildRfc2822Message(message.from, message.to, message.subject, message.text),
    );

    const response = await this.gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    const messageId = response.data.id;
    if (!messageId) throw new Error('Gmail API did not return a message id.');
    return { messageId, threadId: response.data.threadId ?? undefined };
  }
}

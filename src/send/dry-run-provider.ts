import { randomUUID } from 'node:crypto';
import type { OutgoingEmail, SendProvider, SendResult } from './types.js';

/**
 * Never touches the network. Prints the exact email that would be sent and
 * returns a fake id — this is what DRY_RUN=true routes through regardless of
 * which real provider is configured, and what every test uses.
 */
export class DryRunSendProvider implements SendProvider {
  readonly name = 'dry-run';

  async send(message: OutgoingEmail): Promise<SendResult> {
    console.log('--- DRY RUN: would send this email ---');
    console.log(`To: ${message.to}`);
    console.log(`Subject: ${message.subject}`);
    console.log('');
    console.log(message.text);
    console.log('--- end of dry-run email ---');
    return { messageId: `dry-run-${randomUUID()}` };
  }
}

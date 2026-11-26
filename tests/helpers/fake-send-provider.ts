import { randomUUID } from 'node:crypto';
import type { OutgoingEmail, SendProvider, SendResult } from '../../src/send/types.js';

export class FakeSendProvider implements SendProvider {
  readonly name = 'fake';
  readonly sent: OutgoingEmail[] = [];
  private failNextWith: Error | null = null;

  async send(message: OutgoingEmail): Promise<SendResult> {
    if (this.failNextWith) {
      const error = this.failNextWith;
      this.failNextWith = null;
      throw error;
    }
    this.sent.push(message);
    return { messageId: `fake-${randomUUID()}`, threadId: `fake-thread-${randomUUID()}` };
  }

  failNext(error: Error): void {
    this.failNextWith = error;
  }
}

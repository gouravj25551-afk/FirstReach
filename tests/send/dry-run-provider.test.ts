import { describe, expect, it, vi } from 'vitest';
import { DryRunSendProvider } from '../../src/send/dry-run-provider.js';

describe('DryRunSendProvider', () => {
  it('prints the full email and returns a fake id without touching the network', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const provider = new DryRunSendProvider();

    const result = await provider.send({
      from: '"Priya Shah" <priya@example.com>',
      to: 'hiring@acme-fintech.example.com',
      subject: 'Fintech Backend Intern — quick intro',
      text: 'Hi Acme Fintech team,\nBody line.\n\n--\nPriya Shah',
    });

    expect(result.messageId).toMatch(/^dry-run-/);

    const printed = logSpy.mock.calls.flat().join('\n');
    expect(printed).toContain('hiring@acme-fintech.example.com');
    expect(printed).toContain('Fintech Backend Intern — quick intro');
    expect(printed).toContain('Body line.');

    logSpy.mockRestore();
  });
});

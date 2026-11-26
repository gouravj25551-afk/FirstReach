import { describe, expect, it } from 'vitest';
import {
  assertHasRequiredFooter,
  composeFinalEmail,
  MissingFooterError,
} from '../../src/send/compose.js';
import type { Profile } from '../../src/pipeline/types.js';

const profile: Profile = {
  name: 'Priya Shah',
  pitch: 'Final-year CS student.',
  contactLine: '123 Example Street, Bangalore',
};

const draft = { subject: 'Hi', body: 'Body line one.\nBody line two.' };

describe('composeFinalEmail', () => {
  it('appends a footer with the sender name, contact line, and opt-out notice', () => {
    const { text } = composeFinalEmail(draft, profile);
    expect(text).toContain('Body line one.');
    expect(text).toContain(profile.name);
    expect(text).toContain(profile.contactLine);
    expect(text).toMatch(/reply stop/i);
  });
});

describe('assertHasRequiredFooter', () => {
  it('passes for a properly composed email', () => {
    const { text } = composeFinalEmail(draft, profile);
    expect(() => assertHasRequiredFooter(text, profile)).not.toThrow();
  });

  it('refuses an email missing the sender name', () => {
    const text = `Body only.\n\n--\n${profile.contactLine}\nReply STOP and I won't contact you again.`;
    expect(() => assertHasRequiredFooter(text, profile)).toThrow(MissingFooterError);
  });

  it('refuses an email missing the contact line', () => {
    const text = `Body only.\n\n--\n${profile.name}\nReply STOP and I won't contact you again.`;
    expect(() => assertHasRequiredFooter(text, profile)).toThrow(/contact line/);
  });

  it('refuses an email missing the opt-out notice', () => {
    const text = `Body only.\n\n--\n${profile.name}\n${profile.contactLine}`;
    expect(() => assertHasRequiredFooter(text, profile)).toThrow(/opt-out/);
  });
});

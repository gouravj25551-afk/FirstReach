import { describe, expect, it } from 'vitest';
import { assertValidDraftContent, draft, DraftValidationError } from '../../src/pipeline/draft.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../../src/ai/types.js';

const role = {
  company: 'Acme Fintech',
  title: 'Fintech Backend Intern',
  location: 'Bangalore, India',
  apply_url: 'https://acme-fintech.example.com/apply/1',
  source_url: 'https://acme-fintech.example.com/careers',
};

const profile = {
  name: 'Priya Shah',
  pitch: 'Final-year CS student focused on backend systems.',
  contactLine: '123 Example Street, Bangalore',
};
const project = {
  name: 'ledgerlite',
  description: 'A small double-entry ledger library in TypeScript.',
};

function fakeProvider(data: unknown): AiProvider {
  return {
    name: 'fake',
    complete: async <T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> => ({
      data: request.schema.parse(data) as T,
      usage: { inputTokens: 5, outputTokens: 5, costUsd: 0 },
    }),
  };
}

describe('draft', () => {
  it('returns a validated subject/body and passes stage-specific context to the provider', async () => {
    let seenContext: unknown;
    const provider: AiProvider = {
      name: 'fake',
      complete: async (request) => {
        seenContext = request.context;
        return {
          data: request.schema.parse({
            subject: 'Quick note re: Fintech Backend Intern',
            body:
              'Hi Acme Fintech team,\n' +
              "I'd love to apply for the Fintech Backend Intern role.\n" +
              'I built ledgerlite, a small double-entry ledger library in TypeScript.\n' +
              "It's the kind of transaction consistency problem your ledger service deals with.\n" +
              'Would you be open to a quick chat about the role?\n' +
              'Thanks for your time.',
          }),
          usage: { inputTokens: 5, outputTokens: 5, costUsd: 0 },
        };
      },
    };

    const outcome = await draft(42, role, profile, project, provider);

    expect(outcome.draft.subject).toContain('Fintech Backend Intern');
    expect(outcome.draft.body).toBeTruthy();
    expect(seenContext).toMatchObject({ companyId: 42, role, profile, project });
  });

  it('rejects a response missing a required field', async () => {
    const provider = fakeProvider({ subject: 'only a subject' });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow();
  });

  it('rejects a draft over 7 lines', async () => {
    const provider = fakeProvider({
      subject: 'Hi',
      body: Array.from({ length: 8 }, (_, i) => `Line ${i + 1} mentions Acme Fintech.`).join('\n'),
    });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(DraftValidationError);
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(
      /over the 7-line limit/,
    );
  });

  it('rejects a draft under 5 lines', async () => {
    const provider = fakeProvider({ subject: 'Hi', body: 'One line about Acme Fintech only.' });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(
      /under the 5-line minimum/,
    );
  });

  it('rejects a draft with no subject line', async () => {
    const provider = fakeProvider({
      subject: '   ',
      body: Array.from({ length: 5 }, (_, i) => `Line ${i + 1} about Acme Fintech.`).join('\n'),
    });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(/missing a subject/);
  });

  it('rejects a draft that implies an invented relationship', async () => {
    const provider = fakeProvider({
      subject: 'Hi',
      body:
        'Hi Acme Fintech team,\n' +
        'We met at the conference last month.\n' +
        "I'd love to apply for the Fintech Backend Intern role.\n" +
        'I built ledgerlite, a small ledger library.\n' +
        'Would you be open to a quick chat?',
    });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(
      /invented-relationship|we met/i,
    );
  });

  it('rejects a draft that never mentions the company it is supposedly about', async () => {
    const provider = fakeProvider({
      subject: 'Hi',
      body: Array.from({ length: 5 }, (_, i) => `Line ${i + 1} about the role in general.`).join(
        '\n',
      ),
    });
    await expect(draft(42, role, profile, project, provider)).rejects.toThrow(
      /never mentions the company/,
    );
  });

  it('accepts a well-formed 5-7 line draft that mentions the company', () => {
    expect(() =>
      assertValidDraftContent(
        {
          subject: 'Fintech Backend Intern at Acme Fintech',
          body: Array.from({ length: 6 }, (_, i) => `Line ${i + 1} about Acme Fintech.`).join('\n'),
        },
        role,
      ),
    ).not.toThrow();
  });
});

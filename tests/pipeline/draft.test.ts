import { describe, expect, it } from 'vitest';
import { draft } from '../../src/pipeline/draft.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../../src/ai/types.js';

const role = {
  company: 'Acme Fintech',
  title: 'Fintech Backend Intern',
  location: 'Bangalore, India',
  apply_url: 'https://acme-fintech.example.com/apply/1',
  source_url: 'https://acme-fintech.example.com/careers',
};

const profile = { name: 'Priya Shah', pitch: 'Final-year CS student focused on backend systems.' };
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
            body: 'Hi team...',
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
});

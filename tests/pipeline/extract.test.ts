import { describe, expect, it } from 'vitest';
import { extract } from '../../src/pipeline/extract.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../../src/ai/types.js';
import type { FetchedPage } from '../../src/pipeline/types.js';

function fakeProvider(data: unknown[]): AiProvider {
  return {
    name: 'fake',
    complete: async <T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> => {
      const parsed = request.schema.parse(data) as T;
      return { data: parsed, usage: { inputTokens: 42, outputTokens: 7, costUsd: 0.001 } };
    },
  };
}

const page: FetchedPage = {
  url: 'https://acme-fintech.example.com/careers',
  title: 'Careers',
  text: 'Fintech Backend Intern in Bangalore. Apply: https://acme-fintech.example.com/apply/1',
  fetchedAt: '2026-11-01T00:00:00.000Z',
};

describe('extract', () => {
  it('returns an empty result without calling the provider when there are no pages', async () => {
    let called = false;
    const provider: AiProvider = {
      name: 'fake',
      complete: async () => {
        called = true;
        throw new Error('should not be called');
      },
    };

    const outcome = await extract([], provider);
    expect(outcome).toEqual({
      roles: [],
      droppedCount: 0,
      droppedReasons: [],
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    });
    expect(called).toBe(false);
  });

  it('keeps valid roles and drops invalid ones, per the hard source_url rule', async () => {
    const provider = fakeProvider([
      {
        company: 'Acme Fintech',
        title: 'Fintech Backend Intern',
        location: 'Bangalore, India',
        apply_url: 'https://acme-fintech.example.com/apply/1',
        date_posted: '2026-11-01',
        source_url: page.url,
      },
      {
        // Missing source_url entirely — must be dropped per the hard rule.
        company: 'Ghost Corp',
        title: 'Phantom Role',
        apply_url: 'https://ghost.example.com/apply',
      },
      {
        // apply_url is not even a URL — must be dropped.
        company: 'Broken Corp',
        title: 'Broken Role',
        apply_url: 'not-a-url',
        source_url: page.url,
      },
    ]);

    const outcome = await extract([page], provider);

    expect(outcome.roles).toHaveLength(1);
    expect(outcome.roles[0]?.company).toBe('Acme Fintech');
    expect(outcome.roles[0]?.source_url).toBe(page.url);
    expect(outcome.droppedCount).toBe(2);
    expect(outcome.droppedReasons).toHaveLength(2);
    expect(outcome.droppedReasons[0]?.reason).toMatch(/source_url/);
    expect(outcome.droppedReasons[1]?.reason).toMatch(/apply_url/);
    expect(outcome.usage).toEqual({ inputTokens: 42, outputTokens: 7, costUsd: 0.001 });
  });

  it('passes the page text/url as context so the provider (or /niche-extract skill) can see it', async () => {
    let seenContext: unknown;
    const provider: AiProvider = {
      name: 'fake',
      complete: async (request) => {
        seenContext = request.context;
        return {
          data: request.schema.parse([]),
          usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
        };
      },
    };

    await extract([page], provider);
    expect(seenContext).toEqual({ pages: [{ url: page.url, title: page.title, text: page.text }] });
  });
});

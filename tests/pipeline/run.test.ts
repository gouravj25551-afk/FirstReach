import { afterEach, describe, expect, it } from 'vitest';
import { runPipeline } from '../../src/pipeline/run.js';
import { openDb, type Db } from '../../src/pipeline/store.js';
import type { Env } from '../../src/config/env.js';
import type { Providers } from '../../src/ai/provider-factory.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../../src/ai/types.js';
import {
  htmlResponse,
  jsonResponse,
  loadFixtureText,
  notFoundResponse,
} from '../helpers/fixtures.js';

const careersHtml = loadFixtureText('pages/acme-careers.html');
const CAREERS_URL = 'https://acme-fintech.example.com/careers';
const APPLY_URL = 'https://acme-fintech.example.com/careers/apply/123';

function fakeProvider<T>(build: (request: CompletionRequest<T>) => unknown): AiProvider {
  return {
    name: 'fake',
    complete: async (request): Promise<CompletionResult<unknown>> => ({
      data: request.schema.parse(build(request as CompletionRequest<T>)),
      usage: { inputTokens: 10, outputTokens: 10, costUsd: 0 },
    }),
  };
}

function testFetch(): typeof fetch {
  return (async (input: string | URL) => {
    const url = new URL(input.toString());

    if (url.pathname === '/robots.txt') return notFoundResponse(); // no robots.txt => allowed
    if (url.hostname === 'www.googleapis.com') {
      return jsonResponse({
        items: [{ link: CAREERS_URL, title: 'Careers at Acme Fintech', snippet: 'We are hiring' }],
      });
    }
    if (url.hostname === 'hn.algolia.com') return jsonResponse({ hits: [] });
    if (url.toString() === CAREERS_URL) return htmlResponse(careersHtml);
    if (url.toString() === APPLY_URL) return new Response(null, { status: 200 }); // liveness check
    return notFoundResponse();
  }) as typeof fetch;
}

let db: Db;

afterEach(() => {
  db?.close();
});

describe('runPipeline (end to end with fixtures, no live network)', () => {
  it('turns a niche + location into a stored role with a real source link', async () => {
    db = openDb(':memory:');

    const providers: Providers = {
      plan: fakeProvider(() => ({ queries: ['fintech internship Bangalore'] })),
      extract: fakeProvider(() => [
        {
          company: 'Acme Fintech',
          title: 'Fintech Backend Intern',
          location: 'Bangalore, India',
          apply_url: APPLY_URL,
          date_posted: '2026-11-01',
          source_url: CAREERS_URL,
        },
      ]),
      draft: fakeProvider(() => ({ subject: 'unused', body: 'unused' })),
    };

    const env = {
      MAX_SEARCHES_PER_RUN: 5,
      MAX_PAGES_PER_RUN: 10,
      GOOGLE_SEARCH_API_KEY: 'key',
      GOOGLE_SEARCH_ENGINE_ID: 'cx',
    } as Env;

    const result = await runPipeline(
      'fintech internships',
      'Bangalore',
      env,
      providers,
      db,
      testFetch(),
    );

    expect(result.roles).toHaveLength(1);
    const [role] = result.roles;
    expect(role?.companyName).toBe('Acme Fintech');
    expect(role?.sourceUrl).toBe(CAREERS_URL);
    expect(role?.applyUrl).toBe(APPLY_URL);
    expect(role?.verified).toBe(true);
    expect(result.droppedRoleCount).toBe(0);
    expect(result.usage.plan.inputTokens).toBe(10);
  });

  it('drops every candidate role when the apply link is dead, leaving nothing to store', async () => {
    db = openDb(':memory:');

    const providers: Providers = {
      plan: fakeProvider(() => ({ queries: ['fintech internship Bangalore'] })),
      extract: fakeProvider(() => [
        {
          company: 'Acme Fintech',
          title: 'Fintech Backend Intern',
          apply_url: 'https://acme-fintech.example.com/careers/apply/dead-link',
          source_url: CAREERS_URL,
        },
      ]),
      draft: fakeProvider(() => ({ subject: 'unused', body: 'unused' })),
    };

    const env = {
      MAX_SEARCHES_PER_RUN: 5,
      MAX_PAGES_PER_RUN: 10,
      GOOGLE_SEARCH_API_KEY: 'key',
      GOOGLE_SEARCH_ENGINE_ID: 'cx',
    } as Env;

    const result = await runPipeline(
      'fintech internships',
      'Bangalore',
      env,
      providers,
      db,
      testFetch(),
    );
    expect(result.roles).toHaveLength(0);
  });
});

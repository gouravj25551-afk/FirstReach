import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createServer, type ServerDeps } from '../src/server.js';
import { openDb, storeRoles, type Db } from '../src/pipeline/store.js';
import type { Env } from '../src/config/env.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../src/ai/types.js';
import type { VerifiedRole } from '../src/pipeline/types.js';

const PROFILE_FIXTURE_PATH = new URL('./fixtures/profile/valid-profile.md', import.meta.url)
  .pathname;

function unusedProvider(name: string): AiProvider {
  return {
    name,
    complete: () => {
      throw new Error(`${name} provider should not be called in this test`);
    },
  };
}

function stubDraftProvider(
  body: string,
  subject = 'Fintech Backend Intern at Acme Fintech',
): AiProvider {
  return {
    name: 'stub-draft',
    complete: async <T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> => ({
      data: request.schema.parse({ subject, body }) as T,
      usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
    }),
  };
}

const VALID_BODY =
  'Hi Acme Fintech team,\n' +
  "I'd love to apply for the Fintech Backend Intern role.\n" +
  'I built ledgerlite, a small double-entry ledger library.\n' +
  "It's relevant to your ledger service.\n" +
  'Would you be open to a quick chat?\n' +
  'Thanks for your time.';

function seedRole(db: Db): { roleId: number; companyId: number } {
  const role: VerifiedRole = {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    date_posted: '2026-11-01',
    source_url: 'https://acme-fintech.example.com/careers',
    domain: 'acme-fintech.example.com',
    verified: true,
    manualApply: false,
  };
  const [stored] = storeRoles(db, [role]);
  return { roleId: stored!.id, companyId: stored!.companyId };
}

function testDeps(overrides: Partial<ServerDeps> = {}): ServerDeps {
  return {
    env: { MAX_SEARCHES_PER_RUN: 5, PROFILE_PATH: PROFILE_FIXTURE_PATH } as Env,
    providers: {
      plan: unusedProvider('plan'),
      extract: unusedProvider('extract'),
      draft: unusedProvider('draft'),
    },
    db: openDb(':memory:'),
    ...overrides,
  };
}

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function listen(deps: ServerDeps): Promise<string> {
  const app = createServer(deps);
  server = app.listen(0);
  await new Promise((resolve) => server?.once('listening', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('expected a bound TCP address');
  }
  return `http://localhost:${address.port}`;
}

describe('createServer', () => {
  it('responds to /health with ok status', async () => {
    const baseUrl = await listen(testDeps());
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({ status: 'ok' });
  });

  it('rejects /api/runs requests missing niche or location', async () => {
    const baseUrl = await listen(testDeps());
    const response = await fetch(`${baseUrl}/api/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ niche: '' }),
    });
    expect(response.status).toBe(400);
  });

  describe('/api/drafts', () => {
    it('creates a draft for a role using the active provider, with no live AI call', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const response = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body.status).toBe('draft');
      expect(body.companyName).toBe('Acme Fintech');
      expect(body.sourceUrl).toBe('https://acme-fintech.example.com/careers');
    });

    it('returns 404 for an unknown roleId', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId: 999 }),
      });
      expect(response.status).toBe(404);
    });

    it('returns 422 and stores nothing when the AI draft fails validation', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider('Just one line.'); // too short
      const baseUrl = await listen(deps);

      const response = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      expect(response.status).toBe(422);

      const listResponse = await fetch(`${baseUrl}/api/drafts`);
      expect(await listResponse.json()).toEqual([]);
    });

    it('lists drafts, and approve/reject follow the allowed status transitions', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const createResponse = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const created = await createResponse.json();

      const listResponse = await fetch(`${baseUrl}/api/drafts`);
      expect(await listResponse.json()).toHaveLength(1);

      const approveResponse = await fetch(`${baseUrl}/api/drafts/${created.id}/approve`, {
        method: 'POST',
      });
      expect(approveResponse.status).toBe(200);
      expect((await approveResponse.json()).status).toBe('approved');

      // Approved is terminal in Phase 2: rejecting it must fail with a 409.
      const rejectResponse = await fetch(`${baseUrl}/api/drafts/${created.id}/reject`, {
        method: 'POST',
      });
      expect(rejectResponse.status).toBe(409);
    });

    it('edits a draft while still in "draft" status', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const createResponse = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const created = await createResponse.json();

      const editResponse = await fetch(`${baseUrl}/api/drafts/${created.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subject: 'Edited subject', body: created.body }),
      });
      expect(editResponse.status).toBe(200);
      expect((await editResponse.json()).subject).toBe('Edited subject');
    });

    it('regenerates a rejected draft back to "draft" with new content', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const createResponse = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const created = await createResponse.json();

      await fetch(`${baseUrl}/api/drafts/${created.id}/reject`, { method: 'POST' });

      deps.providers.draft = stubDraftProvider(VALID_BODY, 'Regenerated subject');
      const regenResponse = await fetch(`${baseUrl}/api/drafts/${created.id}/regenerate`, {
        method: 'POST',
      });
      const regenerated = await regenResponse.json();
      expect(regenResponse.status).toBe(200);
      expect(regenerated.status).toBe('draft');
      expect(regenerated.subject).toBe('Regenerated subject');
    });
  });
});

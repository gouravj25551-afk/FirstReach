import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { createServer, type ServerDeps } from '../src/server.js';
import { openDb, storeRoles, type Db } from '../src/pipeline/store.js';
import { storeRunLog } from '../src/pipeline/run-log.js';
import type { Env } from '../src/config/env.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../src/ai/types.js';
import type { VerifiedRole } from '../src/pipeline/types.js';
import { loadFixtureJson, loadFixtureText } from './helpers/fixtures.js';

const PROFILE_FIXTURE_PATH = new URL('./fixtures/profile/valid-profile.md', import.meta.url)
  .pathname;
const TRUST_WEIGHTS_FIXTURE_PATH = new URL('./fixtures/trust-weights.json', import.meta.url)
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
    env: {
      MAX_SEARCHES_PER_RUN: 5,
      PROFILE_PATH: PROFILE_FIXTURE_PATH,
      DRY_RUN: true, // /api/send/confirm must never touch a real provider in tests
      SENDER_EMAIL: 'priya@example.com',
      DAILY_SEND_LIMIT: 20,
      FOLLOW_UP_DELAY_DAYS: 7,
      TRUST_WEIGHTS_PATH: TRUST_WEIGHTS_FIXTURE_PATH,
    } as Env,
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
  vi.unstubAllGlobals();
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

  describe('run logs', () => {
    it('GET /api/runs lists summaries newest first, with no per-run detail', async () => {
      const deps = testDeps();
      storeRunLog(deps.db, {
        runId: 'run-1',
        niche: 'fintech internships',
        location: 'Bangalore',
        queries: ['fintech internship Bangalore'],
        pagesRead: 2,
        pagesSkipped: [],
        rolesFound: 1,
        rolesDropped: [],
        startedAt: '2026-11-27T10:00:00.000Z',
        finishedAt: '2026-11-27T10:00:01.000Z',
      });
      storeRunLog(deps.db, {
        runId: 'run-2',
        niche: 'backend internships',
        location: 'Pune',
        queries: ['backend internship Pune'],
        pagesRead: 3,
        pagesSkipped: [{ url: 'https://dead.example.com', reason: 'HTTP 404' }],
        rolesFound: 0,
        rolesDropped: [{ raw: {}, reason: 'apply_url: Required' }],
        startedAt: '2026-11-27T11:00:00.000Z',
        finishedAt: '2026-11-27T11:00:01.000Z',
      });

      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/runs`);
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.map((r: { runId: string }) => r.runId)).toEqual(['run-2', 'run-1']);
      expect(body[0].rolesDroppedCount).toBe(1);
      expect(body[0].queries).toBeUndefined();
    });

    it('GET /api/runs/:runId returns full detail, including dropped reasons', async () => {
      const deps = testDeps();
      storeRunLog(deps.db, {
        runId: 'run-1',
        niche: 'fintech internships',
        location: 'Bangalore',
        queries: ['fintech internship Bangalore'],
        pagesRead: 2,
        pagesSkipped: [{ url: 'https://dead.example.com', reason: 'HTTP 404' }],
        rolesFound: 1,
        rolesDropped: [{ raw: { company: 'Ghost' }, reason: 'source_url: Required' }],
        startedAt: '2026-11-27T10:00:00.000Z',
        finishedAt: '2026-11-27T10:00:01.000Z',
      });

      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/runs/run-1`);
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.queries).toEqual(['fintech internship Bangalore']);
      expect(body.pagesSkipped).toEqual([{ url: 'https://dead.example.com', reason: 'HTTP 404' }]);
      expect(body.rolesDropped[0].reason).toBe('source_url: Required');
    });

    it('GET /api/runs/:runId returns 404 for an unknown run id', async () => {
      const baseUrl = await listen(testDeps());
      const response = await fetch(`${baseUrl}/api/runs/nonexistent`);
      expect(response.status).toBe(404);
    });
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

    it('is idempotent: re-POSTing for the same role returns the existing draft, no second AI call', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      let callCount = 0;
      deps.providers.draft = {
        name: 'counting-stub',
        complete: async (request) => {
          callCount += 1;
          return {
            data: request.schema.parse({ subject: 'Subject', body: VALID_BODY }),
            usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
          };
        },
      };
      const baseUrl = await listen(deps);

      const first = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const firstBody = await first.json();

      const second = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const secondBody = await second.json();

      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(secondBody.id).toBe(firstBody.id);
      expect(callCount).toBe(1);

      const listResponse = await fetch(`${baseUrl}/api/drafts`);
      expect(await listResponse.json()).toHaveLength(1);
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

  describe('sending', () => {
    async function createApprovedDraft(baseUrl: string, deps: ServerDeps): Promise<number> {
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);

      const createResponse = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });
      const created = await createResponse.json();

      await fetch(`${baseUrl}/api/drafts/${created.id}/recipient`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientEmail: 'hiring@acme-fintech.example.com' }),
      });
      await fetch(`${baseUrl}/api/drafts/${created.id}/approve`, { method: 'POST' });
      return created.id;
    }

    it('sets a recipient email on a draft, rejecting a malformed one', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const created = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      }).then((r) => r.json());

      const badResponse = await fetch(`${baseUrl}/api/drafts/${created.id}/recipient`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientEmail: 'not-an-email' }),
      });
      expect(badResponse.status).toBe(422);

      const goodResponse = await fetch(`${baseUrl}/api/drafts/${created.id}/recipient`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientEmail: 'hiring@acme-fintech.example.com' }),
      });
      expect(goodResponse.status).toBe(200);
      expect((await goodResponse.json()).recipientEmail).toBe('hiring@acme-fintech.example.com');
    });

    it('records and lists an opt-out', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);

      const response = await fetch(`${baseUrl}/api/opt-outs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'Bye@Acme.example.com', reason: 'replied STOP' }),
      });
      expect(response.status).toBe(201);

      const listed = await fetch(`${baseUrl}/api/opt-outs`).then((r) => r.json());
      expect(listed).toEqual([
        expect.objectContaining({ email: 'bye@acme.example.com', reason: 'replied STOP' }),
      ]);
    });

    it('previews an approved, fully-configured draft as ready to send', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const draftId = await createApprovedDraft(baseUrl, deps);

      const preview = await fetch(`${baseUrl}/api/send/preview`).then((r) => r.json());
      expect(preview.items).toHaveLength(1);
      expect(preview.items[0]).toMatchObject({ draftId, ready: true });
      expect(preview.items[0].composedText).toMatch(/reply stop/i);
    });

    it('sends only the confirmed draftIds via DRY_RUN and marks them sent', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const draftId = await createApprovedDraft(baseUrl, deps);

      const confirmResponse = await fetch(`${baseUrl}/api/send/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draftIds: [draftId] }),
      });
      const body = await confirmResponse.json();

      expect(confirmResponse.status).toBe(200);
      expect(body.results).toEqual([
        { draftId, ok: true, messageId: expect.stringContaining('dry-run-') },
      ]);

      const refetched = await fetch(`${baseUrl}/api/drafts/${draftId}`).then((r) => r.json());
      expect(refetched.status).toBe('sent');
    });

    it('refuses to send a draft that was never approved, via the confirm route', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      const created = await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      }).then((r) => r.json());
      // Still "draft" — never approved, never given a recipient.

      const confirmResponse = await fetch(`${baseUrl}/api/send/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draftIds: [created.id] }),
      });
      const body = await confirmResponse.json();
      expect(body.results[0]).toMatchObject({ ok: false });
      expect(body.results[0].error).toMatch(/not "approved"/);
    });
  });

  describe('/api/follow-ups/check', () => {
    it('creates a follow-up draft for a send old enough with no reply', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const { roleId, companyId } = seedRole(deps.db);

      const created = deps.db
        .prepare(
          `INSERT INTO drafts (company_id, role_id, subject, body, status, recipient_email, sent_at, created_at, updated_at)
           VALUES (?, ?, 'Hi', 'a\nb\nc\nd\ne', 'approved', 'hiring@acme-fintech.example.com', NULL, datetime('now'), datetime('now'))`,
        )
        .run(companyId, roleId);
      const eightDaysAgo = new Date();
      eightDaysAgo.setUTCDate(eightDaysAgo.getUTCDate() - 8);
      deps.db
        .prepare(`UPDATE drafts SET status = 'sent', sent_at = ? WHERE id = ?`)
        .run(eightDaysAgo.toISOString(), created.lastInsertRowid);

      deps.providers.draft = stubDraftProvider(VALID_BODY, 'Following up');

      const response = await fetch(`${baseUrl}/api/follow-ups/check`, { method: 'POST' });
      const result = await response.json();

      expect(response.status).toBe(200);
      expect(result.created).toHaveLength(1);
      expect(result.created[0].followUpOf).toBe(Number(created.lastInsertRowid));
    });
  });

  describe('reply detection', () => {
    it('/api/replies/check uses the SMTP stub when SEND_PROVIDER is not gmail', async () => {
      const deps = testDeps(); // default env has no SEND_PROVIDER=gmail
      const baseUrl = await listen(deps);

      const response = await fetch(`${baseUrl}/api/replies/check`, { method: 'POST' });
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.checked).toBe(0);
      expect(body.note).toMatch(/cannot check replies automatically/i);
    });

    it('/api/drafts/:id/mark-replied records a reply and cancels a pending follow-up', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const { roleId, companyId } = seedRole(deps.db);

      const original = deps.db
        .prepare(
          `INSERT INTO drafts (company_id, role_id, subject, body, status, recipient_email, sent_at, created_at, updated_at)
           VALUES (?, ?, 'Hi', 'a\nb\nc\nd\ne', 'sent', 'hiring@acme-fintech.example.com', datetime('now'), datetime('now'), datetime('now'))`,
        )
        .run(companyId, roleId);
      const followUp = deps.db
        .prepare(
          `INSERT INTO drafts (company_id, role_id, subject, body, status, follow_up_of, created_at, updated_at)
           VALUES (?, ?, 'Following up', 'a\nb\nc\nd\ne', 'draft', ?, datetime('now'), datetime('now'))`,
        )
        .run(companyId, roleId, original.lastInsertRowid);

      const response = await fetch(
        `${baseUrl}/api/drafts/${original.lastInsertRowid}/mark-replied`,
        {
          method: 'POST',
        },
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.draft.repliedAt).toBeTruthy();
      expect(body.cancelledFollowUpId).toBe(Number(followUp.lastInsertRowid));

      const refetchedFollowUp = await fetch(
        `${baseUrl}/api/drafts/${followUp.lastInsertRowid}`,
      ).then((r) => r.json());
      expect(refetchedFollowUp.status).toBe('rejected');
    });

    it('/api/drafts/:id/mark-replied returns 404 for an unknown draft', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/drafts/999/mark-replied`, { method: 'POST' });
      expect(response.status).toBe(404);
    });
  });

  describe('/api/tracker', () => {
    it('returns one row per company with cap usage', async () => {
      const deps = testDeps();
      const { roleId } = seedRole(deps.db);
      deps.providers.draft = stubDraftProvider(VALID_BODY);
      const baseUrl = await listen(deps);

      await fetch(`${baseUrl}/api/drafts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roleId }),
      });

      const data = await fetch(`${baseUrl}/api/tracker`).then((r) => r.json());
      expect(data.rows).toHaveLength(1);
      expect(data.rows[0]).toMatchObject({ companyName: 'Acme Fintech', status: 'draft' });
      expect(data.capLimit).toBe(20);
    });
  });

  describe('/api/companies/:id/trust', () => {
    it('is "unknown" before any check has ever run', async () => {
      const deps = testDeps();
      const { companyId } = seedRole(deps.db);
      const baseUrl = await listen(deps);

      const data = await fetch(`${baseUrl}/api/companies/${companyId}/trust`).then((r) => r.json());
      expect(data.company).toMatchObject({ name: 'Acme Fintech' });
      expect(data.trust.score).toBeNull();
      expect(data.trust.breakdown).toEqual([]);
    });

    it('returns 404 for an unknown company', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/companies/999/trust`);
      expect(response.status).toBe(404);
    });

    // POST .../trust/check actually calls fetch() (website check, search
    // API) with no fetchImpl override at the route level — exercising it
    // here would be a real network call. That path is covered at the unit
    // level instead, with an injected fetchImpl: tests/trust/company-trust.test.ts.
  });

  describe('/api/companies/:id/contacts/check', () => {
    it('reports the friendly "add a key" message — no network call made — when neither key is set', async () => {
      const deps = testDeps();
      const { companyId } = seedRole(deps.db);
      const baseUrl = await listen(deps);

      // No global fetch stub installed at all: if the route tried to make a
      // real network call here, it would hit the real internet and this
      // test would hang/fail rather than silently pass.
      const response = await fetch(`${baseUrl}/api/companies/${companyId}/contacts/check`, {
        method: 'POST',
      });
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.contacts).toHaveLength(2);
      expect(body.contacts.every((c: { status: string }) => c.status === 'skipped_no_key')).toBe(
        true,
      );
    });

    it('returns found contacts from both providers when keys are set, using a stubbed fetch', async () => {
      const deps = testDeps();
      deps.env = {
        ...deps.env,
        HUNTER_API_KEY: 'hunter-test-key',
        APOLLO_API_KEY: 'apollo-test-key',
      };
      const { companyId } = seedRole(deps.db);
      const baseUrl = await listen(deps);

      // The route's own fetch() calls (to Hunter/Apollo) and this test's
      // fetch() calls (to its own local server) share the same global —
      // anything addressed to our own baseUrl passes through to the real
      // fetch; only outbound "external API" calls are faked.
      const realFetch = globalThis.fetch;
      const hunterFixture = loadFixtureJson('hunter/domain-search-found.json');
      const apolloFixture = loadFixtureJson('apollo/people-search-found.json');
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL, init?: RequestInit) => {
          const url = input.toString();
          if (url.startsWith(baseUrl)) return realFetch(input, init);
          if (url.includes('hunter.io')) {
            return new Response(JSON.stringify(hunterFixture), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (url.includes('apollo.io')) {
            return new Response(JSON.stringify(apolloFixture), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          throw new Error(`Unexpected fetch in test: ${url}`);
        }),
      );

      const response = await fetch(`${baseUrl}/api/companies/${companyId}/contacts/check`, {
        method: 'POST',
      });
      const body = await response.json();

      expect(response.status).toBe(200);
      const hunter = body.contacts.find((c: { provider: string }) => c.provider === 'hunter');
      const apollo = body.contacts.find((c: { provider: string }) => c.provider === 'apollo');
      expect(hunter).toMatchObject({ status: 'found', email: 'info@example-fintech-labs.test' });
      expect(apollo).toMatchObject({
        status: 'found',
        email: 'jordan@demo-ledger.test',
        name: 'Jordan Example',
        title: 'Talent Acquisition Lead',
      });

      // GET reads back exactly what was just stored, with no further network call.
      vi.unstubAllGlobals();
      const getResponse = await fetch(`${baseUrl}/api/companies/${companyId}/contacts`);
      const getBody = await getResponse.json();
      expect(getBody.contacts).toHaveLength(2);
    });

    it('returns 404 for an unknown company', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/companies/999/contacts/check`, {
        method: 'POST',
      });
      expect(response.status).toBe(404);
    });
  });

  describe('/api/companies/:id/career-page', () => {
    it('rejects an invalid URL before ever touching the network', async () => {
      const deps = testDeps();
      const { companyId } = seedRole(deps.db);
      const baseUrl = await listen(deps);

      const response = await fetch(`${baseUrl}/api/companies/${companyId}/career-page`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'not-a-url' }),
      });
      expect(response.status).toBe(400);
    });

    it('extracts and stores roles from a readable page, using a stubbed fetch + AI provider', async () => {
      const careersHtml = loadFixtureText('pages/acme-careers.html');
      const deps = testDeps();
      const { companyId } = seedRole(deps.db);
      deps.providers.extract = {
        name: 'stub-extract',
        complete: async <T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> => ({
          data: request.schema.parse([
            {
              company: 'Acme Fintech',
              title: 'Fintech Backend Intern',
              location: 'Bangalore, India',
              apply_url: 'https://acme-fintech.example.com/careers/apply/123',
              date_posted: '2026-11-01',
              source_url: 'https://acme-fintech.example.com/careers',
            },
          ]) as T,
          usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
        }),
      };
      const baseUrl = await listen(deps);
      const realFetch = globalThis.fetch;

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL, init?: RequestInit) => {
          const raw = input.toString();
          if (raw.startsWith(baseUrl)) return realFetch(input, init);
          const url = new URL(raw);
          if (url.pathname === '/robots.txt') return new Response('not found', { status: 404 });
          if (url.pathname === '/careers') {
            return new Response(careersHtml, {
              status: 200,
              headers: { 'content-type': 'text/html' },
            });
          }
          if (url.pathname === '/careers/apply/123') {
            // verify()'s HEAD-then-GET apply-link check
            return new Response(null, { status: 200 });
          }
          throw new Error(`Unexpected fetch in test: ${raw}`);
        }),
      );

      const response = await fetch(`${baseUrl}/api/companies/${companyId}/career-page`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://acme-fintech.example.com/careers' }),
      });
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.status).toBe('ok');
      expect(body.roles).toHaveLength(1);
      expect(body.roles[0]).toMatchObject({
        title: 'Fintech Backend Intern',
        sourceUrl: 'https://acme-fintech.example.com/careers',
      });
    });

    it('reports client_rendered (not a guess, not an error) for a page with no static content', async () => {
      const clientRenderedHtml = loadFixtureText('pages/client-rendered-careers.html');
      const deps = testDeps();
      const { companyId } = seedRole(deps.db);
      const baseUrl = await listen(deps);
      const realFetch = globalThis.fetch;

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL, init?: RequestInit) => {
          const raw = input.toString();
          if (raw.startsWith(baseUrl)) return realFetch(input, init);
          const url = new URL(raw);
          if (url.pathname === '/robots.txt') return new Response('not found', { status: 404 });
          return new Response(clientRenderedHtml, {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }),
      );

      const response = await fetch(`${baseUrl}/api/companies/${companyId}/career-page`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://spa-co.example.com/careers' }),
      });
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body.status).toBe('client_rendered');
      expect(body.roles).toEqual([]);
      expect(body.detail).toMatch(/client-rendered/);
    });

    it('returns 404 for an unknown company', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/companies/999/career-page`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/careers' }),
      });
      expect(response.status).toBe(404);
    });
  });
  describe('/api/roles', () => {
    it('returns stored roles, filterable by hiring status and location in SQL', async () => {
      const deps = testDeps();
      seedRole(deps.db); // Acme Fintech, verified, Bangalore
      const baseUrl = await listen(deps);

      const all = await fetch(`${baseUrl}/api/roles`).then((r) => r.json());
      expect(all).toHaveLength(1);

      const verified = await fetch(`${baseUrl}/api/roles?hiringStatus=verified`).then((r) =>
        r.json(),
      );
      expect(verified).toHaveLength(1);

      const unverified = await fetch(`${baseUrl}/api/roles?hiringStatus=unverified`).then((r) =>
        r.json(),
      );
      expect(unverified).toEqual([]);

      const wrongLocation = await fetch(`${baseUrl}/api/roles?location=Mumbai`).then((r) =>
        r.json(),
      );
      expect(wrongLocation).toEqual([]);
    });

    it('rejects an invalid query parameter', async () => {
      const deps = testDeps();
      const baseUrl = await listen(deps);
      const response = await fetch(`${baseUrl}/api/roles?trustMin=not-a-number`);
      expect(response.status).toBe(400);
    });
  });
});

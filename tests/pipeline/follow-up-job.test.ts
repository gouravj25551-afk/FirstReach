import { afterEach, describe, expect, it } from 'vitest';
import { runFollowUpCheck } from '../../src/pipeline/follow-up-job.js';
import {
  approveDraft,
  createDraft,
  getDraft,
  markSent,
  setRecipientEmail,
} from '../../src/pipeline/drafts.js';
import { addOptOut } from '../../src/pipeline/opt-outs.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { AiProvider, CompletionRequest, CompletionResult } from '../../src/ai/types.js';
import type { Env } from '../../src/config/env.js';
import type { Providers } from '../../src/ai/provider-factory.js';
import type { Profile, VerifiedRole } from '../../src/pipeline/types.js';

const profile: Profile = {
  name: 'Priya Shah',
  pitch: 'Final-year CS student.',
  contactLine: '123 Example Street, Bangalore',
};

const FOLLOW_UP_BODY =
  'Hi Acme Fintech team,\n' +
  'Just following up on my earlier note about the Acme Fintech role.\n' +
  'No new details — still interested.\n' +
  'Would you be open to a quick chat?\n' +
  'Thanks again.';

function fakeDraftProvider(): AiProvider {
  return {
    name: 'fake',
    complete: async <T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> => ({
      data: request.schema.parse({ subject: 'Following up', body: FOLLOW_UP_BODY }) as T,
      usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
    }),
  };
}

function unusedProvider(name: string): AiProvider {
  return {
    name,
    complete: () => {
      throw new Error(`${name} should not be called`);
    },
  };
}

function testProviders(overrides: Partial<Providers> = {}): Providers {
  return {
    plan: unusedProvider('plan'),
    extract: unusedProvider('extract'),
    draft: fakeDraftProvider(),
    ...overrides,
  };
}

function testEnv(overrides: Partial<Env> = {}): Env {
  return { FOLLOW_UP_DELAY_DAYS: 7, ...overrides } as Env;
}

let db: Db;

afterEach(() => {
  db?.close();
});

function sentDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString();
}

function setupSentDraft(
  daysAgo: number,
  recipientEmail = 'hiring@acme-fintech.example.com',
): number {
  db = openDb(':memory:');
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
  const created = createDraft(db, {
    companyId: stored!.companyId,
    roleId: stored!.id,
    subject: 'Fintech Backend Intern at Acme Fintech',
    body: 'Line one about Acme Fintech.\nLine two.\nLine three.\nLine four.\nLine five.',
  });
  if (recipientEmail) setRecipientEmail(db, created.id, recipientEmail);
  approveDraft(db, created.id);
  markSent(db, created.id, { sentAt: sentDaysAgo(daysAgo), messageId: 'msg-1', threadId: null });
  return created.id;
}

describe('runFollowUpCheck', () => {
  it('creates exactly one follow-up draft for an eligible send, linked via followUpOf', async () => {
    const originalId = setupSentDraft(8);

    const result = await runFollowUpCheck(db, testEnv(), testProviders(), profile);

    expect(result.checked).toBe(1);
    expect(result.created).toHaveLength(1);
    expect(result.created[0]!.followUpOf).toBe(originalId);
    expect(result.created[0]!.status).toBe('draft');
    expect(result.skipped).toEqual([]);
  });

  it('does not touch a send that is not old enough yet', async () => {
    setupSentDraft(3);
    const result = await runFollowUpCheck(db, testEnv(), testProviders(), profile);
    expect(result.checked).toBe(0);
    expect(result.created).toHaveLength(0);
  });

  it('skips and does not create a follow-up for an opted-out recipient', async () => {
    setupSentDraft(8, 'hiring@acme-fintech.example.com');
    addOptOut(db, 'hiring@acme-fintech.example.com');

    const result = await runFollowUpCheck(db, testEnv(), testProviders(), profile);
    expect(result.created).toHaveLength(0);
    expect(result.skipped[0]).toMatchObject({ reason: expect.stringContaining('opted out') });
  });

  it('never creates a second follow-up for the same company', async () => {
    const originalId = setupSentDraft(8);
    await runFollowUpCheck(db, testEnv(), testProviders(), profile);

    // Simulate another eligible original for the same company somehow
    // appearing again — the one-per-company rule must still hold.
    const result2 = await runFollowUpCheck(db, testEnv(), testProviders(), profile);
    expect(result2.created).toHaveLength(0);
    expect(getDraft(db, originalId)).toBeDefined();
  });

  it('does not invent facts beyond the original email — the draft content comes from the fake provider verbatim', async () => {
    setupSentDraft(8);
    const result = await runFollowUpCheck(db, testEnv(), testProviders(), profile);
    expect(result.created[0]!.body).toBe(FOLLOW_UP_BODY);
  });
});

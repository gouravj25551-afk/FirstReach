import { afterEach, describe, expect, it } from 'vitest';
import { buildSendPreview, sendApprovedDrafts } from '../../src/send/send-service.js';
import {
  approveDraft,
  createDraft,
  getDraft,
  setRecipientEmail,
} from '../../src/pipeline/drafts.js';
import { addOptOut } from '../../src/pipeline/opt-outs.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { Env } from '../../src/config/env.js';
import type { Profile, VerifiedRole } from '../../src/pipeline/types.js';
import { FakeSendProvider } from '../helpers/fake-send-provider.js';

const profile: Profile = {
  name: 'Priya Shah',
  pitch: 'Final-year CS student.',
  contactLine: '123 Example Street, Bangalore',
};

function testEnv(overrides: Partial<Env> = {}): Env {
  return { DAILY_SEND_LIMIT: 20, SENDER_EMAIL: 'priya@example.com', ...overrides } as Env;
}

let db: Db;

afterEach(() => {
  db?.close();
});

function setupApprovedDraft(recipientEmail = 'hiring@acme-fintech.example.com') {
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
  return created.id;
}

describe('buildSendPreview', () => {
  it('marks an approved, fully-configured draft as ready with the exact composed text', () => {
    const draftId = setupApprovedDraft();
    const preview = buildSendPreview(db, testEnv(), profile);

    expect(preview.items).toHaveLength(1);
    const item = preview.items[0]!;
    expect(item.draftId).toBe(draftId);
    expect(item.ready).toBe(true);
    expect(item.composedText).toContain('Priya Shah');
    expect(item.composedText).toMatch(/reply stop/i);
  });

  it('blocks a draft with no recipient email', () => {
    setupApprovedDraft('');
    const preview = buildSendPreview(db, testEnv(), profile);
    expect(preview.items[0]!.ready).toBe(false);
    expect(preview.items[0]!.blockedReason).toMatch(/no recipient email/i);
  });

  it('blocks a draft whose recipient has opted out', () => {
    setupApprovedDraft('hiring@acme-fintech.example.com');
    addOptOut(db, 'hiring@acme-fintech.example.com');
    const preview = buildSendPreview(db, testEnv(), profile);
    expect(preview.items[0]!.ready).toBe(false);
    expect(preview.items[0]!.blockedReason).toMatch(/opted out/i);
  });

  it('blocks everything when SENDER_EMAIL is not configured', () => {
    setupApprovedDraft();
    const preview = buildSendPreview(db, testEnv({ SENDER_EMAIL: undefined }), profile);
    expect(preview.items[0]!.ready).toBe(false);
    expect(preview.items[0]!.blockedReason).toMatch(/SENDER_EMAIL/);
  });

  it("reports today's cap usage", () => {
    const draftId = setupApprovedDraft();
    markSentDirectly(draftId);
    const preview = buildSendPreview(db, testEnv({ DAILY_SEND_LIMIT: 5 }), profile);
    expect(preview.capUsedToday).toBe(1);
    expect(preview.capRemainingToday).toBe(4);
  });

  function markSentDirectly(id: number): void {
    db.prepare(`UPDATE drafts SET status='sent', sent_at=? WHERE id=?`).run(
      new Date().toISOString(),
      id,
    );
  }
});

describe('sendApprovedDrafts', () => {
  it('sends a ready draft and marks it sent', async () => {
    const draftId = setupApprovedDraft();
    const provider = new FakeSendProvider();

    const results = await sendApprovedDrafts(db, testEnv(), profile, provider, [draftId], {
      sleepFn: async () => undefined,
    });

    expect(results).toEqual([{ draftId, ok: true, messageId: expect.stringContaining('fake-') }]);
    expect(getDraft(db, draftId)?.status).toBe('sent');
    expect(provider.sent).toHaveLength(1);
    expect(provider.sent[0]!.to).toBe('hiring@acme-fintech.example.com');
    expect(provider.sent[0]!.text).toMatch(/reply stop/i);
  });

  it('refuses to send a draft that is not approved', async () => {
    db = openDb(':memory:');
    const role: VerifiedRole = {
      company: 'Acme Fintech',
      title: 'Intern',
      apply_url: 'https://acme-fintech.example.com/apply/1',
      source_url: 'https://acme-fintech.example.com/careers',
      domain: 'acme-fintech.example.com',
      verified: true,
      manualApply: false,
    };
    const [stored] = storeRoles(db, [role]);
    const created = createDraft(db, {
      companyId: stored!.companyId,
      roleId: stored!.id,
      subject: 'Hi',
      body: 'a\nb\nc\nd\ne',
    });
    setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
    // Deliberately left as "draft", not approved.

    const provider = new FakeSendProvider();
    const results = await sendApprovedDrafts(db, testEnv(), profile, provider, [created.id]);

    expect(results[0]).toMatchObject({ ok: false });
    expect(results[0]!.error).toMatch(/not "approved"/);
    expect(provider.sent).toHaveLength(0);
    expect(getDraft(db, created.id)?.status).toBe('draft');
  });

  it('stops the batch once the daily cap is reached, without sending the rest', async () => {
    const first = setupApprovedDraft('hiring@acme-fintech.example.com');
    const created2 = createDraft(db, {
      companyId: getDraft(db, first)!.companyId,
      roleId: getDraft(db, first)!.roleId,
      subject: 'Second',
      body: 'a\nb\nc\nd\ne',
    });
    setRecipientEmail(db, created2.id, 'second@acme-fintech.example.com');
    approveDraft(db, created2.id);

    const provider = new FakeSendProvider();
    const results = await sendApprovedDrafts(
      db,
      testEnv({ DAILY_SEND_LIMIT: 1 }),
      profile,
      provider,
      [first, created2.id],
      { sleepFn: async () => undefined },
    );

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ ok: true });
    expect(results[1]).toMatchObject({
      ok: false,
      error: expect.stringContaining('Daily send limit'),
    });
    expect(provider.sent).toHaveLength(1);
    expect(getDraft(db, created2.id)?.status).toBe('approved'); // never touched
  });

  it('never sends to an opted-out recipient', async () => {
    const draftId = setupApprovedDraft('hiring@acme-fintech.example.com');
    addOptOut(db, 'hiring@acme-fintech.example.com');

    const provider = new FakeSendProvider();
    const results = await sendApprovedDrafts(db, testEnv(), profile, provider, [draftId]);

    expect(results[0]).toMatchObject({ ok: false, error: expect.stringContaining('opted out') });
    expect(provider.sent).toHaveLength(0);
    expect(getDraft(db, draftId)?.status).toBe('approved');
  });

  it('leaves a failed send as "approved" with the error recorded, never marked sent', async () => {
    const draftId = setupApprovedDraft();
    const provider = new FakeSendProvider();
    provider.failNext(new Error('SMTP connection refused'));

    const results = await sendApprovedDrafts(db, testEnv(), profile, provider, [draftId]);

    expect(results[0]).toMatchObject({ ok: false, error: 'SMTP connection refused' });
    const draft = getDraft(db, draftId);
    expect(draft?.status).toBe('approved');
    expect(draft?.sendError).toBe('SMTP connection refused');
    expect(draft?.sentAt).toBeNull();
  });

  it('waits a random delay between sends, within the given range', async () => {
    const first = setupApprovedDraft('hiring@acme-fintech.example.com');
    const created2 = createDraft(db, {
      companyId: getDraft(db, first)!.companyId,
      roleId: getDraft(db, first)!.roleId,
      subject: 'Second',
      body: 'a\nb\nc\nd\ne',
    });
    setRecipientEmail(db, created2.id, 'second@acme-fintech.example.com');
    approveDraft(db, created2.id);

    const sleepCalls: number[] = [];
    const provider = new FakeSendProvider();
    await sendApprovedDrafts(db, testEnv(), profile, provider, [first, created2.id], {
      delayMsRange: [30_000, 60_000],
      randomFn: () => 0.5,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    expect(sleepCalls).toEqual([45_000]); // only between the two sends, never after the last
  });
});

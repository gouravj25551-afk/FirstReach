import { afterEach, describe, expect, it } from 'vitest';
import { buildTrackerData } from '../../src/pipeline/tracker.js';
import {
  approveDraft,
  createDraft,
  markReplied,
  markSent,
  rejectDraft,
  setRecipientEmail,
} from '../../src/pipeline/drafts.js';
import { addOptOut } from '../../src/pipeline/opt-outs.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { Env } from '../../src/config/env.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';

function testEnv(overrides: Partial<Env> = {}): Env {
  return { DAILY_SEND_LIMIT: 20, ...overrides } as Env;
}

let db: Db;

afterEach(() => {
  db?.close();
});

function setupRole(companySuffix = ''): { companyId: number; roleId: number } {
  const role: VerifiedRole = {
    company: `Acme Fintech${companySuffix}`,
    title: 'Fintech Backend Intern',
    apply_url: `https://acme-fintech${companySuffix}.example.com/apply/1`,
    source_url: `https://acme-fintech${companySuffix}.example.com/careers`,
    domain: `acme-fintech${companySuffix}.example.com`,
    verified: true,
    manualApply: false,
  };
  const [stored] = storeRoles(db, [role]);
  return { companyId: stored!.companyId, roleId: stored!.id };
}

describe('buildTrackerData', () => {
  it('shows "draft" for a freshly created draft', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });

    const data = buildTrackerData(db, testEnv());
    expect(data.rows).toHaveLength(1);
    expect(data.rows[0]).toMatchObject({ companyName: 'Acme Fintech', status: 'draft' });
  });

  it('reflects approved and sent status', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
    approveDraft(db, created.id);

    let data = buildTrackerData(db, testEnv());
    expect(data.rows[0]!.status).toBe('approved');

    markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'm1', threadId: null });
    data = buildTrackerData(db, testEnv());
    expect(data.rows[0]!.status).toBe('sent');
    expect(data.rows[0]!.sentAt).toBeTruthy();
  });

  it('shows "replied" once a reply is recorded, overriding "sent"', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
    approveDraft(db, created.id);
    markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'm1', threadId: null });
    markReplied(db, created.id, new Date().toISOString());

    const data = buildTrackerData(db, testEnv());
    expect(data.rows[0]!.status).toBe('replied');
    expect(data.rows[0]!.repliedAt).toBeTruthy();
  });

  it('shows "followed_up" once a follow-up exists, regardless of the follow-up\'s own status', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
    approveDraft(db, created.id);
    markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'm1', threadId: null });

    createDraft(db, {
      companyId,
      roleId,
      subject: 'Following up',
      body: 'a\nb\nc\nd\ne',
      followUpOf: created.id,
    });

    const data = buildTrackerData(db, testEnv());
    expect(data.rows).toHaveLength(1); // still one row for the company, not two
    expect(data.rows[0]!.status).toBe('followed_up');
    expect(data.rows[0]!.hasFollowUp).toBe(true);
  });

  it('shows "opted_out" overriding everything else', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
    approveDraft(db, created.id);
    markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'm1', threadId: null });
    addOptOut(db, 'hiring@acme-fintech.example.com');

    const data = buildTrackerData(db, testEnv());
    expect(data.rows[0]!.status).toBe('opted_out');
  });

  it('shows "rejected" for a rejected draft with no further activity', () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    rejectDraft(db, created.id);

    const data = buildTrackerData(db, testEnv());
    expect(data.rows[0]!.status).toBe('rejected');
  });

  it('reports one row per company even with multiple companies', () => {
    db = openDb(':memory:');
    const a = setupRole('-a');
    const b = setupRole('-b');
    createDraft(db, {
      companyId: a.companyId,
      roleId: a.roleId,
      subject: 'Hi',
      body: 'a\nb\nc\nd\ne',
    });
    createDraft(db, {
      companyId: b.companyId,
      roleId: b.roleId,
      subject: 'Hi',
      body: 'a\nb\nc\nd\ne',
    });

    const data = buildTrackerData(db, testEnv());
    expect(data.rows).toHaveLength(2);
  });

  it("reports today's cap usage from the env limit and actual sends", () => {
    db = openDb(':memory:');
    const { companyId, roleId } = setupRole();
    const created = createDraft(db, { companyId, roleId, subject: 'Hi', body: 'a\nb\nc\nd\ne' });
    approveDraft(db, created.id);
    markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'm1', threadId: null });

    const data = buildTrackerData(db, testEnv({ DAILY_SEND_LIMIT: 5 }));
    expect(data.capUsedToday).toBe(1);
    expect(data.capLimit).toBe(5);
  });
});

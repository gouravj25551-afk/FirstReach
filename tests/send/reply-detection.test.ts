import { afterEach, describe, expect, it, vi } from 'vitest';

// googleapis constructs a real OAuth2 client + Gmail API client internally
// (buildGmailClient in gmail-provider.ts) — there's no injection point, so
// the module itself is mocked. threadsGetMock is declared via vi.hoisted
// so it exists before the hoisted vi.mock factory below runs.
const threadsGetMock = vi.hoisted(() => vi.fn());

vi.mock('googleapis', () => {
  class FakeOAuth2 {
    setCredentials(): void {}
  }
  return {
    google: {
      auth: { OAuth2: FakeOAuth2 },
      gmail: vi.fn(() => ({
        users: { threads: { get: threadsGetMock } },
      })),
    },
  };
});

import { checkGmailReplies, checkSmtpRepliesStub } from '../../src/send/reply-detection.js';
import { approveDraft, createDraft, getDraft, markSent } from '../../src/pipeline/drafts.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';
import type { Env } from '../../src/config/env.js';

let db: Db;

afterEach(() => {
  db?.close();
  threadsGetMock.mockReset();
});

const GMAIL_ENV = {
  GMAIL_CLIENT_ID: 'client-id',
  GMAIL_CLIENT_SECRET: 'client-secret',
  GMAIL_REDIRECT_URI: 'https://developers.google.com/oauthplayground',
  GMAIL_REFRESH_TOKEN: 'refresh-token',
} as Env;

function seedSentDraft(threadId: string | null): number {
  db = openDb(':memory:');
  const role: VerifiedRole = {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
    location: 'Bangalore, India',
    apply_url: 'https://acme-fintech.example.com/apply/1',
    source_url: 'https://acme-fintech.example.com/careers',
    domain: 'acme-fintech.example.com',
    verified: true,
    manualApply: false,
  };
  const [stored] = storeRoles(db, [role]);
  const draft = createDraft(db, {
    companyId: stored!.companyId,
    roleId: stored!.id,
    subject: 'Subject',
    body: 'a\nb\nc\nd\ne',
  });
  approveDraft(db, draft.id);
  db.prepare(`UPDATE drafts SET recipient_email = ? WHERE id = ?`).run(
    'priya@example.com',
    draft.id,
  );
  markSent(db, draft.id, { sentAt: new Date().toISOString(), messageId: 'msg-1', threadId });
  return draft.id;
}

describe('checkGmailReplies', () => {
  it('marks a draft replied when the thread has more than one message', async () => {
    const draftId = seedSentDraft('thread-1');
    threadsGetMock.mockResolvedValue({ data: { messages: [{}, {}] } });

    const result = await checkGmailReplies(db, GMAIL_ENV);

    expect(result.checked).toBe(1);
    expect(result.repliedDraftIds).toEqual([draftId]);
    expect(getDraft(db, draftId)?.repliedAt).not.toBeNull();
  });

  it('leaves a draft untouched when the thread still has only the one message we sent', async () => {
    const draftId = seedSentDraft('thread-2');
    threadsGetMock.mockResolvedValue({ data: { messages: [{}] } });

    const result = await checkGmailReplies(db, GMAIL_ENV);

    expect(result.checked).toBe(1);
    expect(result.repliedDraftIds).toEqual([]);
    expect(getDraft(db, draftId)?.repliedAt).toBeNull();
  });

  it('cancels a pending follow-up when a reply is found', async () => {
    const draftId = seedSentDraft('thread-3');
    const original = getDraft(db, draftId)!;
    const followUp = createDraft(db, {
      companyId: original.companyId,
      roleId: original.roleId,
      subject: 'Follow-up',
      body: 'a\nb\nc\nd\ne',
      followUpOf: draftId,
    });
    threadsGetMock.mockResolvedValue({ data: { messages: [{}, {}] } });

    const result = await checkGmailReplies(db, GMAIL_ENV);

    expect(result.cancelledFollowUpIds).toEqual([followUp.id]);
    expect(getDraft(db, followUp.id)?.status).toBe('rejected');
  });

  it('checks zero threads (and never calls the Gmail client) when nothing is awaiting a reply', async () => {
    db = openDb(':memory:');

    const result = await checkGmailReplies(db, GMAIL_ENV);

    expect(result).toEqual({ checked: 0, repliedDraftIds: [], cancelledFollowUpIds: [] });
    expect(threadsGetMock).not.toHaveBeenCalled();
  });

  it('does not check a sent draft with no Gmail thread id', async () => {
    seedSentDraft(null);

    const result = await checkGmailReplies(db, GMAIL_ENV);

    expect(result.checked).toBe(0);
    expect(threadsGetMock).not.toHaveBeenCalled();
  });
});

describe('checkSmtpRepliesStub', () => {
  it('is a pure no-op: checks nothing, marks nothing replied, cancels nothing', () => {
    const result = checkSmtpRepliesStub();

    expect(result.checked).toBe(0);
    expect(result.repliedDraftIds).toEqual([]);
    expect(result.cancelledFollowUpIds).toEqual([]);
    expect(result.note).toMatch(/cannot check replies automatically/i);
  });
});

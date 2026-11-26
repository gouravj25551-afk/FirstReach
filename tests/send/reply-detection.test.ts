import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveDraft,
  createDraft,
  getDraft,
  markSent,
  setRecipientEmail,
} from '../../src/pipeline/drafts.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { Env } from '../../src/config/env.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';
import { checkSmtpRepliesStub } from '../../src/send/reply-detection.js';

const threadsGetMock = vi.fn();

vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: vi.fn().mockImplementation(function () {
        return { setCredentials: vi.fn() };
      }),
    },
    gmail: vi.fn().mockImplementation(() => ({
      users: { threads: { get: threadsGetMock } },
    })),
  },
}));

const { checkGmailReplies } = await import('../../src/send/reply-detection.js');

function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    SEND_PROVIDER: 'gmail',
    DRY_RUN: false,
    GMAIL_CLIENT_ID: 'id',
    GMAIL_CLIENT_SECRET: 'secret',
    GMAIL_REDIRECT_URI: 'https://localhost/oauth2callback',
    GMAIL_REFRESH_TOKEN: 'refresh',
    ...overrides,
  } as Env;
}

let db: Db;

beforeEach(() => {
  threadsGetMock.mockReset();
});

afterEach(() => {
  db?.close();
});

function setupSentDraft(threadId: string | null) {
  db = openDb(':memory:');
  const role: VerifiedRole = {
    company: 'Acme Fintech',
    title: 'Fintech Backend Intern',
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
  approveDraft(db, created.id);
  markSent(db, created.id, { sentAt: new Date().toISOString(), messageId: 'msg-1', threadId });
  return created.id;
}

describe('checkGmailReplies', () => {
  it('marks a draft replied when its thread has more than one message', async () => {
    const draftId = setupSentDraft('thread-1');
    threadsGetMock.mockResolvedValue({ data: { messages: [{ id: 'm1' }, { id: 'm2' }] } });

    const result = await checkGmailReplies(db, testEnv());

    expect(result.checked).toBe(1);
    expect(result.repliedDraftIds).toEqual([draftId]);
    expect(getDraft(db, draftId)?.repliedAt).toBeTruthy();
  });

  it('leaves a draft alone when its thread still has only the one message we sent', async () => {
    const draftId = setupSentDraft('thread-1');
    threadsGetMock.mockResolvedValue({ data: { messages: [{ id: 'm1' }] } });

    const result = await checkGmailReplies(db, testEnv());

    expect(result.repliedDraftIds).toEqual([]);
    expect(getDraft(db, draftId)?.repliedAt).toBeNull();
  });

  it('reports the cancelled follow-up id when a reply arrives after one was already generated', async () => {
    const draftId = setupSentDraft('thread-1');
    const original = getDraft(db, draftId)!;
    const followUp = createDraft(db, {
      companyId: original.companyId,
      roleId: original.roleId,
      subject: 'Following up',
      body: 'a\nb\nc\nd\ne',
      followUpOf: draftId,
    });
    threadsGetMock.mockResolvedValue({ data: { messages: [{ id: 'm1' }, { id: 'm2' }] } });

    const result = await checkGmailReplies(db, testEnv());

    expect(result.cancelledFollowUpIds).toEqual([followUp.id]);
    expect(getDraft(db, followUp.id)?.status).toBe('rejected');
  });

  it('does not check drafts with no Gmail thread id', async () => {
    setupSentDraft(null);
    const result = await checkGmailReplies(db, testEnv());
    expect(result.checked).toBe(0);
    expect(threadsGetMock).not.toHaveBeenCalled();
  });
});

describe('checkSmtpRepliesStub', () => {
  it('is a documented no-op', () => {
    const result = checkSmtpRepliesStub();
    expect(result.checked).toBe(0);
    expect(result.repliedDraftIds).toEqual([]);
    expect(result.note).toMatch(/cannot check replies automatically/i);
  });
});

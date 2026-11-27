import { afterEach, describe, expect, it } from 'vitest';
import {
  approveDraft,
  countSentToday,
  createDraft,
  DraftNotFoundError,
  editDraftContent,
  findFollowUpCandidates,
  getDraft,
  getDraftByRoleId,
  hasFollowUpForCompany,
  InvalidRecipientError,
  listDrafts,
  listSentAwaitingReply,
  markReplied,
  markSendFailed,
  markSent,
  regenerateDraftContent,
  rejectDraft,
  setRecipientEmail,
  StatusTransitionError,
} from '../../src/pipeline/drafts.js';
import { openDb, storeRoles, type Db } from '../../src/pipeline/store.js';
import type { VerifiedRole } from '../../src/pipeline/types.js';

let db: Db;
let roleId: number;
let companyId: number;

afterEach(() => {
  db?.close();
});

function setupDbWithOneRole(): void {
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
  roleId = stored!.id;
  companyId = stored!.companyId;
}

function draftInput(overrides: Partial<{ subject: string; body: string }> = {}) {
  return {
    companyId,
    roleId,
    subject: overrides.subject ?? 'Fintech Backend Intern at Acme Fintech',
    body:
      overrides.body ??
      'Line one about Acme Fintech.\nLine two.\nLine three.\nLine four.\nLine five.',
  };
}

describe('drafts store', () => {
  it('creates a draft with status "draft" and joined company/role info', () => {
    setupDbWithOneRole();
    const created = createDraft(db, draftInput());

    expect(created.status).toBe('draft');
    expect(created.companyName).toBe('Acme Fintech');
    expect(created.roleTitle).toBe('Fintech Backend Intern');
    expect(created.sourceUrl).toBe('https://acme-fintech.example.com/careers');
    expect(created.applyUrl).toBe('https://acme-fintech.example.com/apply/1');
  });

  it('lists drafts newest first', () => {
    setupDbWithOneRole();
    const first = createDraft(db, draftInput({ subject: 'First' }));
    const second = createDraft(db, draftInput({ subject: 'Second' }));

    const listed = listDrafts(db);
    expect(listed.map((d) => d.id)).toEqual([second.id, first.id]);
  });

  it('throws DraftNotFoundError for a missing id', () => {
    setupDbWithOneRole();
    expect(() => approveDraft(db, 999)).toThrow(DraftNotFoundError);
  });

  describe('getDraftByRoleId', () => {
    it('returns undefined when the role has no draft yet', () => {
      setupDbWithOneRole();
      expect(getDraftByRoleId(db, roleId)).toBeUndefined();
    });

    it('returns the original draft for a role', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      expect(getDraftByRoleId(db, roleId)?.id).toBe(created.id);
    });

    it('excludes a follow-up draft — only the original counts', () => {
      setupDbWithOneRole();
      const original = createDraft(db, draftInput());
      createDraft(db, { ...draftInput({ subject: 'Follow-up' }), followUpOf: original.id });

      expect(getDraftByRoleId(db, roleId)?.id).toBe(original.id);
    });
  });

  describe('status transitions', () => {
    it('allows draft -> approved', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const approved = approveDraft(db, created.id);
      expect(approved.status).toBe('approved');
    });

    it('allows draft -> rejected', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const rejected = rejectDraft(db, created.id);
      expect(rejected.status).toBe('rejected');
    });

    it('does not allow approving an already-approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() => approveDraft(db, created.id)).toThrow(StatusTransitionError);
    });

    it('does not allow rejecting an approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() => rejectDraft(db, created.id)).toThrow(StatusTransitionError);
    });

    it('allows editing only while still "draft"', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const edited = editDraftContent(db, created.id, {
        subject: 'New subject',
        body: created.body,
      });
      expect(edited.subject).toBe('New subject');

      approveDraft(db, created.id);
      expect(() => editDraftContent(db, created.id, { subject: 'x', body: 'y' })).toThrow(
        StatusTransitionError,
      );
    });

    it('allows regenerating from "draft" or "rejected", resetting status to "draft"', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      rejectDraft(db, created.id);

      const regenerated = regenerateDraftContent(db, created.id, {
        subject: 'Regenerated subject',
        body: 'Regenerated body line one.\nLine two.\nLine three.\nLine four.\nLine five.',
      });
      expect(regenerated.status).toBe('draft');
      expect(regenerated.subject).toBe('Regenerated subject');
    });

    it('does not allow regenerating an approved draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);
      expect(() =>
        regenerateDraftContent(db, created.id, { subject: 'x', body: 'y\nz\na\nb\nc' }),
      ).toThrow(StatusTransitionError);
    });

    it('has no code path to "sent" anywhere in Phase 2', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);

      // Every exposed mutation on an approved draft must refuse — there is
      // no function in this module that ever writes status = 'sent'.
      expect(() => rejectDraft(db, created.id)).toThrow(StatusTransitionError);
      expect(() => editDraftContent(db, created.id, { subject: 'x', body: 'y' })).toThrow(
        StatusTransitionError,
      );
      expect(() =>
        regenerateDraftContent(db, created.id, { subject: 'x', body: 'y\nz\na\nb\nc' }),
      ).toThrow(StatusTransitionError);

      expect(getDraft(db, created.id)?.status).toBe('approved');
    });
  });

  describe('recipient email', () => {
    it('accepts a well-formed address and rejects a malformed one', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());

      // Trimmed, but case is preserved — the local part of an email address
      // can technically be case-sensitive, so this never silently rewrites it.
      const updated = setRecipientEmail(db, created.id, '  Hiring@Acme-Fintech.example.com  ');
      expect(updated.recipientEmail).toBe('Hiring@Acme-Fintech.example.com');

      expect(() => setRecipientEmail(db, created.id, 'not-an-email')).toThrow(
        InvalidRecipientError,
      );
    });

    it('can be set while draft, approved, or rejected, but not after sent', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      setRecipientEmail(db, created.id, 'hiring@acme-fintech.example.com');
      approveDraft(db, created.id);
      setRecipientEmail(db, created.id, 'other@acme-fintech.example.com'); // still fine, approved

      markSent(db, created.id, {
        sentAt: new Date().toISOString(),
        messageId: 'msg-1',
        threadId: null,
      });
      expect(() => setRecipientEmail(db, created.id, 'third@acme-fintech.example.com')).toThrow(
        StatusTransitionError,
      );
    });
  });

  describe('sending', () => {
    it('refuses to mark a non-approved draft sent — enforced by the database trigger itself', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput()); // status is "draft", not "approved"

      expect(() =>
        markSent(db, created.id, {
          sentAt: new Date().toISOString(),
          messageId: 'msg-1',
          threadId: null,
        }),
      ).toThrow(StatusTransitionError);

      // Prove the guard is the trigger, not just the app-level check: try to
      // UPDATE status='sent' directly via raw SQL, bypassing markSent() entirely.
      expect(() =>
        db.prepare(`UPDATE drafts SET status = 'sent' WHERE id = ?`).run(created.id),
      ).toThrow(/Only approved drafts can be marked sent/);
    });

    it('marks an approved draft sent with message id and sent_at', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);

      const sentAt = new Date().toISOString();
      const sent = markSent(db, created.id, { sentAt, messageId: 'msg-123', threadId: 'thread-1' });

      expect(sent.status).toBe('sent');
      expect(sent.messageId).toBe('msg-123');
      expect(sent.threadId).toBe('thread-1');
      expect(sent.sentAt).toBe(sentAt);
      expect(countSentToday(db)).toBe(1);
    });

    it('records a failed send without changing status away from "approved"', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      approveDraft(db, created.id);

      const afterFailure = markSendFailed(db, created.id, 'SMTP connection refused');
      expect(afterFailure.status).toBe('approved');
      expect(afterFailure.sendError).toBe('SMTP connection refused');
      expect(countSentToday(db)).toBe(0);
    });

    it('countSentToday only counts drafts actually marked sent', () => {
      setupDbWithOneRole();
      const a = createDraft(db, draftInput({ subject: 'A' }));
      const b = createDraft(db, draftInput({ subject: 'B' }));
      approveDraft(db, a.id);
      approveDraft(db, b.id);

      markSent(db, a.id, { sentAt: new Date().toISOString(), messageId: 'msg-a', threadId: null });
      expect(countSentToday(db)).toBe(1);

      markSendFailed(db, b.id, 'boom');
      expect(countSentToday(db)).toBe(1);
    });
  });

  describe('follow-up eligibility', () => {
    function sentDaysAgo(days: number): string {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() - days);
      return date.toISOString();
    }

    function setupSentDraft(
      daysAgo: number,
      recipientEmail: string = 'hiring@acme-fintech.example.com',
    ): number {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      if (recipientEmail) setRecipientEmail(db, created.id, recipientEmail);
      approveDraft(db, created.id);
      markSent(db, created.id, {
        sentAt: sentDaysAgo(daysAgo),
        messageId: 'msg-1',
        threadId: null,
      });
      return created.id;
    }

    it('finds a send old enough with no reply', () => {
      const id = setupSentDraft(8);
      const candidates = findFollowUpCandidates(db, 7);
      expect(candidates.map((c) => c.id)).toEqual([id]);
    });

    it('excludes a send that is not old enough yet', () => {
      setupSentDraft(3);
      expect(findFollowUpCandidates(db, 7)).toEqual([]);
    });

    it('excludes a send with a reply already recorded', () => {
      const id = setupSentDraft(8);
      db.prepare(`UPDATE drafts SET replied_at = ? WHERE id = ?`).run(new Date().toISOString(), id);
      expect(findFollowUpCandidates(db, 7)).toEqual([]);
    });

    it('excludes a send with no recipient email', () => {
      setupSentDraft(8, '');
      expect(findFollowUpCandidates(db, 7)).toEqual([]);
    });

    it('excludes a company that already has a follow-up', () => {
      const id = setupSentDraft(8);
      const original = getDraft(db, id)!;
      createDraft(db, {
        companyId: original.companyId,
        roleId: original.roleId,
        subject: 'Follow-up',
        body: 'a\nb\nc\nd\ne',
        followUpOf: id,
      });

      expect(hasFollowUpForCompany(db, original.companyId)).toBe(true);
      expect(findFollowUpCandidates(db, 7)).toEqual([]);
    });

    it('refuses a second follow-up for the same company at the database level', () => {
      const id = setupSentDraft(8);
      const original = getDraft(db, id)!;
      createDraft(db, {
        companyId: original.companyId,
        roleId: original.roleId,
        subject: 'First follow-up',
        body: 'a\nb\nc\nd\ne',
        followUpOf: id,
      });

      expect(() =>
        createDraft(db, {
          companyId: original.companyId,
          roleId: original.roleId,
          subject: 'Second follow-up',
          body: 'a\nb\nc\nd\ne',
          followUpOf: id,
        }),
      ).toThrow(/UNIQUE constraint failed/);
    });
  });

  describe('markReplied', () => {
    function setupSentWithFollowUp() {
      setupDbWithOneRole();
      const original = createDraft(db, draftInput());
      setRecipientEmail(db, original.id, 'hiring@acme-fintech.example.com');
      approveDraft(db, original.id);
      markSent(db, original.id, {
        sentAt: new Date().toISOString(),
        messageId: 'msg-1',
        threadId: 'thread-1',
      });

      const followUp = createDraft(db, {
        companyId: original.companyId,
        roleId: original.roleId,
        subject: 'Following up',
        body: 'a\nb\nc\nd\ne',
        followUpOf: original.id,
      });
      return { original, followUp };
    }

    it('records replied_at on the draft', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const repliedAt = new Date().toISOString();

      const { draft: updated } = markReplied(db, created.id, repliedAt);
      expect(updated.repliedAt).toBe(repliedAt);
    });

    it('cancels (rejects) a pending follow-up for the same original', () => {
      const { original, followUp } = setupSentWithFollowUp();

      const { cancelledFollowUpId } = markReplied(db, original.id, new Date().toISOString());
      expect(cancelledFollowUpId).toBe(followUp.id);
      expect(getDraft(db, followUp.id)?.status).toBe('rejected');
    });

    it('cancels an approved-but-not-yet-sent follow-up too', () => {
      const { original, followUp } = setupSentWithFollowUp();
      approveDraft(db, followUp.id);

      const { cancelledFollowUpId } = markReplied(db, original.id, new Date().toISOString());
      expect(cancelledFollowUpId).toBe(followUp.id);
      expect(getDraft(db, followUp.id)?.status).toBe('rejected');
    });

    it('does not touch a follow-up that was already sent', () => {
      const { original, followUp } = setupSentWithFollowUp();
      approveDraft(db, followUp.id);
      markSent(db, followUp.id, {
        sentAt: new Date().toISOString(),
        messageId: 'msg-2',
        threadId: null,
      });

      const { cancelledFollowUpId } = markReplied(db, original.id, new Date().toISOString());
      expect(cancelledFollowUpId).toBeNull();
      expect(getDraft(db, followUp.id)?.status).toBe('sent');
    });

    it('returns null when there is no follow-up to cancel', () => {
      setupDbWithOneRole();
      const created = createDraft(db, draftInput());
      const { cancelledFollowUpId } = markReplied(db, created.id, new Date().toISOString());
      expect(cancelledFollowUpId).toBeNull();
    });
  });

  describe('listSentAwaitingReply', () => {
    it('only returns sent drafts with a thread id and no reply yet', () => {
      setupDbWithOneRole();
      const withThread = createDraft(db, draftInput({ subject: 'With thread' }));
      approveDraft(db, withThread.id);
      markSent(db, withThread.id, {
        sentAt: new Date().toISOString(),
        messageId: 'm1',
        threadId: 't1',
      });

      const withoutThread = createDraft(db, draftInput({ subject: 'Without thread' }));
      approveDraft(db, withoutThread.id);
      markSent(db, withoutThread.id, {
        sentAt: new Date().toISOString(),
        messageId: 'm2',
        threadId: null,
      });

      expect(listSentAwaitingReply(db).map((d) => d.id)).toEqual([withThread.id]);

      markReplied(db, withThread.id, new Date().toISOString());
      expect(listSentAwaitingReply(db)).toEqual([]);
    });
  });
});

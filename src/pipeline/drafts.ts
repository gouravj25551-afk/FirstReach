import type { Db } from './store.js';
import { EmailAddressSchema, type EmailDraft } from './types.js';

export type DraftStatus = 'draft' | 'approved' | 'rejected' | 'sent';

export interface StoredDraft {
  id: number;
  companyId: number;
  roleId: number;
  companyName: string;
  roleTitle: string;
  sourceUrl: string;
  applyUrl: string;
  subject: string;
  body: string;
  status: DraftStatus;
  recipientEmail: string | null;
  sentAt: string | null;
  messageId: string | null;
  threadId: string | null;
  sendError: string | null;
  /** The original draft this is a follow-up to, if any. */
  followUpOf: number | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class StatusTransitionError extends Error {}
export class DraftNotFoundError extends Error {}
export class InvalidRecipientError extends Error {}

interface DraftRow {
  id: number;
  company_id: number;
  role_id: number;
  company_name: string;
  role_title: string;
  source_url: string;
  apply_url: string;
  subject: string;
  body: string;
  status: DraftStatus;
  recipient_email: string | null;
  sent_at: string | null;
  message_id: string | null;
  thread_id: string | null;
  send_error: string | null;
  follow_up_of: number | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
}

function rowToStoredDraft(row: DraftRow): StoredDraft {
  return {
    id: row.id,
    companyId: row.company_id,
    roleId: row.role_id,
    companyName: row.company_name,
    roleTitle: row.role_title,
    sourceUrl: row.source_url,
    applyUrl: row.apply_url,
    subject: row.subject,
    body: row.body,
    status: row.status,
    recipientEmail: row.recipient_email,
    sentAt: row.sent_at,
    messageId: row.message_id,
    threadId: row.thread_id,
    sendError: row.send_error,
    followUpOf: row.follow_up_of,
    repliedAt: row.replied_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_JOINED = `
  SELECT d.id, d.company_id, d.role_id, c.name AS company_name, r.title AS role_title,
         r.source_url, r.apply_url, d.subject, d.body, d.status, d.recipient_email,
         d.sent_at, d.message_id, d.thread_id, d.send_error, d.follow_up_of, d.replied_at,
         d.created_at, d.updated_at
  FROM drafts d
  JOIN companies c ON c.id = d.company_id
  JOIN roles r ON r.id = d.role_id
`;

export function createDraft(
  db: Db,
  input: {
    companyId: number;
    roleId: number;
    subject: string;
    body: string;
    followUpOf?: number;
  },
): StoredDraft {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO drafts (company_id, role_id, subject, body, status, follow_up_of, created_at, updated_at)
       VALUES (@companyId, @roleId, @subject, @body, 'draft', @followUpOf, @now, @now)`,
    )
    .run({ ...input, followUpOf: input.followUpOf ?? null, now });

  const created = getDraft(db, Number(result.lastInsertRowid));
  if (!created) throw new Error('Failed to read back the draft that was just created.');
  return created;
}

export function listDrafts(db: Db): StoredDraft[] {
  // created_at has only millisecond resolution, so two drafts made in quick
  // succession can tie — break ties by id so "newest first" is deterministic.
  const rows = db
    .prepare(`${SELECT_JOINED} ORDER BY d.created_at DESC, d.id DESC`)
    .all() as DraftRow[];
  return rows.map(rowToStoredDraft);
}

export function getDraft(db: Db, id: number): StoredDraft | undefined {
  const row = db.prepare(`${SELECT_JOINED} WHERE d.id = ?`).get(id) as DraftRow | undefined;
  return row ? rowToStoredDraft(row) : undefined;
}

/**
 * The original (non-follow-up) draft for a role, if one already exists.
 * Used to make "create a draft for this role" idempotent: re-clicking
 * Draft on the same role returns the existing draft instead of creating a
 * second one. Follow-ups deliberately reuse the same roleId as the
 * original they're following up on, so they're excluded here — this is
 * only about the first draft for a role, not every draft that touches it.
 */
export function getDraftByRoleId(db: Db, roleId: number): StoredDraft | undefined {
  const row = db
    .prepare(
      `${SELECT_JOINED} WHERE d.role_id = ? AND d.follow_up_of IS NULL ORDER BY d.id ASC LIMIT 1`,
    )
    .get(roleId) as DraftRow | undefined;
  return row ? rowToStoredDraft(row) : undefined;
}

function requireStatus(draft: StoredDraft, allowed: DraftStatus[], action: string): void {
  if (!allowed.includes(draft.status)) {
    throw new StatusTransitionError(
      `Cannot ${action} draft ${draft.id}: it is "${draft.status}", not ${allowed
        .map((s) => `"${s}"`)
        .join(' or ')}.`,
    );
  }
}

export function approveDraft(db: Db, id: number): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['draft'], 'approve');
  return setStatus(db, id, 'approved');
}

export function rejectDraft(db: Db, id: number): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['draft'], 'reject');
  return setStatus(db, id, 'rejected');
}

export function editDraftContent(db: Db, id: number, content: EmailDraft): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['draft'], 'edit');
  return setContent(db, id, content);
}

/** Regenerate replaces the content and resets status to "draft" — allowed from "draft" or "rejected" only. */
export function regenerateDraftContent(db: Db, id: number, content: EmailDraft): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['draft', 'rejected'], 'regenerate');
  return setContent(db, id, content, 'draft');
}

/**
 * The only legitimate sources for a recipient address are a page the tool
 * read or the user's own hands — never the AI. This just records whichever
 * of those the caller already obtained; settable any time before sending.
 */
export function setRecipientEmail(db: Db, id: number, email: string): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['draft', 'approved', 'rejected'], 'set a recipient email on');

  const parsed = EmailAddressSchema.safeParse(email);
  if (!parsed.success) {
    throw new InvalidRecipientError(`"${email}" does not look like an email address.`);
  }

  const now = new Date().toISOString();
  db.prepare(`UPDATE drafts SET recipient_email = ?, updated_at = ? WHERE id = ?`).run(
    parsed.data,
    now,
    id,
  );
  return requireDraft(db, id);
}

/**
 * Marks a draft sent. Guarded twice: the application check below, and a
 * SQLite trigger (see store.ts) that refuses the UPDATE outright if the
 * draft wasn't "approved" a moment ago — a real database-level check, not
 * just application logic that could be bypassed by a future bug.
 */
export function markSent(
  db: Db,
  id: number,
  info: { sentAt: string; messageId: string; threadId: string | null },
): StoredDraft {
  const draft = requireDraft(db, id);
  requireStatus(draft, ['approved'], 'mark sent');

  try {
    db.prepare(
      `UPDATE drafts SET status = 'sent', sent_at = ?, message_id = ?, thread_id = ?, send_error = NULL, updated_at = ?
       WHERE id = ?`,
    ).run(info.sentAt, info.messageId, info.threadId, info.sentAt, id);
  } catch (error) {
    if ((error as Error).message.includes('Only approved drafts can be marked sent')) {
      throw new StatusTransitionError(`Cannot mark draft ${id} sent: it is not "approved".`);
    }
    throw error;
  }
  return requireDraft(db, id);
}

/** A failed send stays "approved" — only the error is recorded, so it can be retried. */
export function markSendFailed(db: Db, id: number, errorMessage: string): StoredDraft {
  requireDraft(db, id);
  const now = new Date().toISOString();
  db.prepare(`UPDATE drafts SET send_error = ?, updated_at = ? WHERE id = ?`).run(
    errorMessage,
    now,
    id,
  );
  return requireDraft(db, id);
}

export function countSentToday(db: Db): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) as n FROM drafts WHERE sent_at IS NOT NULL AND date(sent_at) = date('now')`,
    )
    .get() as { n: number };
  return row.n;
}

/** Hard rule: only one follow-up per company, ever — also enforced by a DB unique index (see store.ts). */
export function hasFollowUpForCompany(db: Db, companyId: number): boolean {
  const row = db
    .prepare(`SELECT 1 FROM drafts WHERE company_id = ? AND follow_up_of IS NOT NULL`)
    .get(companyId);
  return row !== undefined;
}

/**
 * Original (non-follow-up) sends old enough for a follow-up, with no reply
 * recorded yet and no follow-up already made for that company. Opt-outs are
 * filtered by the caller (opt_outs normalizes case; recipient_email here
 * doesn't, so that comparison belongs in JS, not SQL).
 */
export function findFollowUpCandidates(db: Db, minDaysAgo: number): StoredDraft[] {
  const rows = db
    .prepare(
      `${SELECT_JOINED}
       WHERE d.status = 'sent'
         AND d.follow_up_of IS NULL
         AND d.replied_at IS NULL
         AND d.recipient_email IS NOT NULL
         AND julianday('now') - julianday(d.sent_at) >= ?
         AND d.company_id NOT IN (SELECT company_id FROM drafts WHERE follow_up_of IS NOT NULL)`,
    )
    .all(minDaysAgo) as DraftRow[];
  return rows.map(rowToStoredDraft);
}

/** Sent drafts with no reply recorded yet and a Gmail thread to check. */
export function listSentAwaitingReply(db: Db): StoredDraft[] {
  const rows = db
    .prepare(
      `${SELECT_JOINED} WHERE d.status = 'sent' AND d.replied_at IS NULL AND d.thread_id IS NOT NULL`,
    )
    .all() as DraftRow[];
  return rows.map(rowToStoredDraft);
}

export interface MarkRepliedResult {
  draft: StoredDraft;
  /** The pending follow-up (if any) this reply cancelled, by rejecting it. */
  cancelledFollowUpId: number | null;
}

/**
 * Records a reply and cancels whatever follow-up is still pending for this
 * exact original (if one was ever generated) — rejecting it rather than
 * deleting it, so there's a visible record of why it was cancelled. A
 * follow-up that was already sent is left alone; there's nothing to cancel.
 */
export function markReplied(db: Db, id: number, repliedAt: string): MarkRepliedResult {
  requireDraft(db, id);
  const now = new Date().toISOString();
  db.prepare(`UPDATE drafts SET replied_at = ?, updated_at = ? WHERE id = ?`).run(
    repliedAt,
    now,
    id,
  );

  const pendingFollowUp = db
    .prepare(`SELECT id FROM drafts WHERE follow_up_of = ? AND status IN ('draft', 'approved')`)
    .get(id) as { id: number } | undefined;

  let cancelledFollowUpId: number | null = null;
  if (pendingFollowUp) {
    db.prepare(`UPDATE drafts SET status = 'rejected', updated_at = ? WHERE id = ?`).run(
      now,
      pendingFollowUp.id,
    );
    cancelledFollowUpId = pendingFollowUp.id;
  }

  return { draft: requireDraft(db, id), cancelledFollowUpId };
}

function requireDraft(db: Db, id: number): StoredDraft {
  const draft = getDraft(db, id);
  if (!draft) throw new DraftNotFoundError(`No draft with id ${id}.`);
  return draft;
}

function setStatus(db: Db, id: number, status: DraftStatus): StoredDraft {
  const now = new Date().toISOString();
  db.prepare(`UPDATE drafts SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, id);
  return requireDraft(db, id);
}

function setContent(db: Db, id: number, content: EmailDraft, status?: DraftStatus): StoredDraft {
  const now = new Date().toISOString();
  if (status) {
    db.prepare(
      `UPDATE drafts SET subject = ?, body = ?, status = ?, updated_at = ? WHERE id = ?`,
    ).run(content.subject, content.body, status, now, id);
  } else {
    db.prepare(`UPDATE drafts SET subject = ?, body = ?, updated_at = ? WHERE id = ?`).run(
      content.subject,
      content.body,
      now,
      id,
    );
  }
  return requireDraft(db, id);
}

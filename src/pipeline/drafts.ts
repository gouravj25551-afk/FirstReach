import type { Db } from './store.js';
import type { EmailDraft } from './types.js';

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
  createdAt: string;
  updatedAt: string;
}

export class StatusTransitionError extends Error {}
export class DraftNotFoundError extends Error {}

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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_JOINED = `
  SELECT d.id, d.company_id, d.role_id, c.name AS company_name, r.title AS role_title,
         r.source_url, r.apply_url, d.subject, d.body, d.status, d.created_at, d.updated_at
  FROM drafts d
  JOIN companies c ON c.id = d.company_id
  JOIN roles r ON r.id = d.role_id
`;

export function createDraft(
  db: Db,
  input: { companyId: number; roleId: number; subject: string; body: string },
): StoredDraft {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO drafts (company_id, role_id, subject, body, status, created_at, updated_at)
       VALUES (@companyId, @roleId, @subject, @body, 'draft', @now, @now)`,
    )
    .run({ ...input, now });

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

import type { Env } from '../config/env.js';
import { countSentToday, hasFollowUpForCompany, listDrafts, type StoredDraft } from './drafts.js';
import { isOptedOut } from './opt-outs.js';
import type { Db } from './store.js';

export type TrackerStatus =
  'draft' | 'approved' | 'rejected' | 'sent' | 'replied' | 'followed_up' | 'opted_out';

export interface TrackerRow {
  companyId: number;
  companyName: string;
  roleTitle: string;
  draftId: number;
  status: TrackerStatus;
  recipientEmail: string | null;
  sentAt: string | null;
  repliedAt: string | null;
  hasFollowUp: boolean;
}

export interface TrackerData {
  rows: TrackerRow[];
  capUsedToday: number;
  capLimit: number;
}

/**
 * draft/approved/rejected/sent come straight from the row; replied,
 * followed_up, and opted_out are derived — overlaid in that priority order,
 * since they describe something that happened *to* a sent email, not an
 * alternate value of the same status column.
 */
function computeStatus(db: Db, draft: StoredDraft): TrackerStatus {
  if (draft.recipientEmail && isOptedOut(db, draft.recipientEmail)) return 'opted_out';
  if (draft.repliedAt) return 'replied';
  if (hasFollowUpForCompany(db, draft.companyId)) return 'followed_up';
  return draft.status;
}

/**
 * One row per company — represented by its most recent *original* draft
 * (never a follow-up; follow-ups are reflected via the "followed_up"
 * status and the hasFollowUp flag instead of taking over the row).
 */
export function buildTrackerData(db: Db, env: Env): TrackerData {
  const originalsNewestFirst = listDrafts(db).filter((d) => d.followUpOf === null);

  const byCompany = new Map<number, StoredDraft>();
  for (const draft of originalsNewestFirst) {
    if (!byCompany.has(draft.companyId)) byCompany.set(draft.companyId, draft);
  }

  const rows: TrackerRow[] = Array.from(byCompany.values()).map((draft) => ({
    companyId: draft.companyId,
    companyName: draft.companyName,
    roleTitle: draft.roleTitle,
    draftId: draft.id,
    status: computeStatus(db, draft),
    recipientEmail: draft.recipientEmail,
    sentAt: draft.sentAt,
    repliedAt: draft.repliedAt,
    hasFollowUp: hasFollowUpForCompany(db, draft.companyId),
  }));

  return { rows, capUsedToday: countSentToday(db), capLimit: env.DAILY_SEND_LIMIT };
}

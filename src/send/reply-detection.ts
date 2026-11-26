import type { Env } from '../config/env.js';
import { listSentAwaitingReply, markReplied } from '../pipeline/drafts.js';
import type { Db } from '../pipeline/store.js';
import { buildGmailClient } from './gmail-provider.js';
import { gmailConfigFromEnv } from './provider-factory.js';

export interface ReplyCheckResult {
  checked: number;
  repliedDraftIds: number[];
  cancelledFollowUpIds: number[];
  note?: string;
}

/**
 * Gmail is the only provider this tool can check replies for on its own:
 * we sent the original message, so we know its thread id, and the Gmail
 * API lets us read that thread back. Any message in the thread beyond the
 * one we sent is necessarily a reply.
 */
export async function checkGmailReplies(db: Db, env: Env): Promise<ReplyCheckResult> {
  const gmail = buildGmailClient(gmailConfigFromEnv(env));
  const candidates = listSentAwaitingReply(db);

  const repliedDraftIds: number[] = [];
  const cancelledFollowUpIds: number[] = [];

  for (const candidate of candidates) {
    const thread = await gmail.users.threads.get({ userId: 'me', id: candidate.threadId! });
    const messageCount = thread.data.messages?.length ?? 1;
    if (messageCount > 1) {
      const { cancelledFollowUpId } = markReplied(db, candidate.id, new Date().toISOString());
      repliedDraftIds.push(candidate.id);
      if (cancelledFollowUpId !== null) cancelledFollowUpIds.push(cancelledFollowUpId);
    }
  }

  return { checked: candidates.length, repliedDraftIds, cancelledFollowUpIds };
}

/**
 * SMTP has no inbox-reading API this tool can use — there is no automatic
 * reply detection for it. This is a deliberate, documented no-op: SMTP
 * users must check their inbox themselves and call
 * POST /api/drafts/:id/mark-replied (or use the tracker page) when they see
 * a reply. See README "Reply detection" for the full explanation.
 */
export function checkSmtpRepliesStub(): ReplyCheckResult {
  return {
    checked: 0,
    repliedDraftIds: [],
    cancelledFollowUpIds: [],
    note: 'SMTP cannot check replies automatically — check your inbox and mark replies manually.',
  };
}

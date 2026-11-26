import type { Env } from '../config/env.js';
import type { Profile } from '../pipeline/types.js';
import {
  countSentToday,
  getDraft,
  listDrafts,
  markSendFailed,
  markSent,
  type StoredDraft,
} from '../pipeline/drafts.js';
import { isOptedOut } from '../pipeline/opt-outs.js';
import type { Db } from '../pipeline/store.js';
import { assertHasRequiredFooter, composeFinalEmail } from './compose.js';
import type { SendProvider } from './types.js';

export interface SendPreviewItem {
  draftId: number;
  companyName: string;
  roleTitle: string;
  recipientEmail: string | null;
  subject: string;
  /** The exact text that would be sent, footer included — only set when ready. */
  composedText: string | null;
  ready: boolean;
  blockedReason: string | null;
}

export interface SendPreview {
  capLimit: number;
  capUsedToday: number;
  capRemainingToday: number;
  items: SendPreviewItem[];
}

function checkReadiness(
  db: Db,
  draft: StoredDraft,
  profile: Profile,
  senderEmailConfigured: boolean,
): { composedText: string | null; blockedReason: string | null } {
  if (!senderEmailConfigured) {
    return { composedText: null, blockedReason: 'SENDER_EMAIL is not set in .env.' };
  }
  if (!draft.recipientEmail) {
    return { composedText: null, blockedReason: 'No recipient email set on this draft.' };
  }
  if (isOptedOut(db, draft.recipientEmail)) {
    return { composedText: null, blockedReason: 'Recipient has opted out.' };
  }
  try {
    const { text } = composeFinalEmail(draft, profile);
    assertHasRequiredFooter(text, profile);
    return { composedText: text, blockedReason: null };
  } catch (error) {
    return { composedText: null, blockedReason: (error as Error).message };
  }
}

/** Exactly what "npm run send" or the UI's Send button show before anything goes out. */
export function buildSendPreview(db: Db, env: Env, profile: Profile): SendPreview {
  const approved = listDrafts(db).filter((d) => d.status === 'approved');
  const capUsedToday = countSentToday(db);
  const capRemainingToday = Math.max(0, env.DAILY_SEND_LIMIT - capUsedToday);
  const senderEmailConfigured = Boolean(env.SENDER_EMAIL);

  const items: SendPreviewItem[] = approved.map((draft) => {
    const { composedText, blockedReason } = checkReadiness(
      db,
      draft,
      profile,
      senderEmailConfigured,
    );
    return {
      draftId: draft.id,
      companyName: draft.companyName,
      roleTitle: draft.roleTitle,
      recipientEmail: draft.recipientEmail,
      subject: draft.subject,
      composedText,
      ready: blockedReason === null,
      blockedReason,
    };
  });

  return { capLimit: env.DAILY_SEND_LIMIT, capUsedToday, capRemainingToday, items };
}

export interface SendOutcome {
  draftId: number;
  ok: boolean;
  messageId?: string;
  error?: string;
}

export interface SendOptions {
  /** [min, max] milliseconds to randomly wait between emails. Default 30s-60s. */
  delayMsRange?: [number, number];
  randomFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  onProgress?: (info: { draftId: number; index: number; total: number }) => void;
}

/**
 * Sends exactly the draftIds given — never "all approved drafts" implicitly
 * — one at a time, with a random delay between each, stopping the whole
 * batch the moment the daily cap is hit. A failed send is recorded and left
 * "approved" so it can be retried; it is never marked "sent".
 */
export async function sendApprovedDrafts(
  db: Db,
  env: Env,
  profile: Profile,
  provider: SendProvider,
  draftIds: number[],
  options: SendOptions = {},
): Promise<SendOutcome[]> {
  const [minDelayMs, maxDelayMs] = options.delayMsRange ?? [30_000, 60_000];
  const random = options.randomFn ?? Math.random;
  const sleep =
    options.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const senderEmailConfigured = Boolean(env.SENDER_EMAIL);

  const results: SendOutcome[] = [];

  for (let i = 0; i < draftIds.length; i++) {
    const draftId = draftIds[i]!;
    const draft = getDraft(db, draftId);

    if (!draft) {
      results.push({ draftId, ok: false, error: `No draft with id ${draftId}.` });
      continue;
    }

    // Hard rule: only "approved" drafts can be sent. markSent() also enforces
    // this at the database level — this check just gives a clean error
    // without ever reaching the DB call.
    if (draft.status !== 'approved') {
      results.push({
        draftId,
        ok: false,
        error: `Draft ${draftId} is "${draft.status}", not "approved" — refusing to send.`,
      });
      continue;
    }

    if (countSentToday(db) >= env.DAILY_SEND_LIMIT) {
      results.push({
        draftId,
        ok: false,
        error: `Daily send limit (${env.DAILY_SEND_LIMIT}) reached.`,
      });
      break;
    }

    const { composedText, blockedReason } = checkReadiness(
      db,
      draft,
      profile,
      senderEmailConfigured,
    );
    if (blockedReason !== null || composedText === null) {
      results.push({ draftId, ok: false, error: blockedReason ?? 'Not ready to send.' });
      continue;
    }

    const fromHeader = `"${profile.name}" <${env.SENDER_EMAIL}>`;

    try {
      const sendResult = await provider.send({
        from: fromHeader,
        to: draft.recipientEmail!,
        subject: draft.subject,
        text: composedText,
      });
      markSent(db, draftId, {
        sentAt: new Date().toISOString(),
        messageId: sendResult.messageId,
        threadId: sendResult.threadId ?? null,
      });
      results.push({ draftId, ok: true, messageId: sendResult.messageId });
    } catch (error) {
      markSendFailed(db, draftId, (error as Error).message);
      results.push({ draftId, ok: false, error: (error as Error).message });
    }

    options.onProgress?.({ draftId, index: i, total: draftIds.length });

    const isLast = i === draftIds.length - 1;
    if (!isLast) {
      await sleep(minDelayMs + random() * (maxDelayMs - minDelayMs));
    }
  }

  return results;
}

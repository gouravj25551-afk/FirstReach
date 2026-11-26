import type { Providers } from '../ai/provider-factory.js';
import type { Env } from '../config/env.js';
import { followUpDraft } from './draft.js';
import {
  createDraft,
  findFollowUpCandidates,
  hasFollowUpForCompany,
  type StoredDraft,
} from './drafts.js';
import { isOptedOut } from './opt-outs.js';
import { getStoredRole, type Db } from './store.js';
import type { Profile } from './types.js';

export interface FollowUpRunResult {
  checked: number;
  created: StoredDraft[];
  skipped: Array<{ originalDraftId: number; reason: string }>;
}

/**
 * Finds sends old enough for a follow-up, generates one per eligible
 * company (never more than one, ever — see hasFollowUpForCompany and the
 * DB unique index in store.ts), and stores each as a new "draft" for the
 * user to review in the same approval queue. Never sends anything itself.
 */
export async function runFollowUpCheck(
  db: Db,
  env: Env,
  providers: Providers,
  profile: Profile,
): Promise<FollowUpRunResult> {
  const candidates = findFollowUpCandidates(db, env.FOLLOW_UP_DELAY_DAYS);

  const created: StoredDraft[] = [];
  const skipped: Array<{ originalDraftId: number; reason: string }> = [];

  for (const original of candidates) {
    if (!original.recipientEmail) {
      skipped.push({ originalDraftId: original.id, reason: 'no recipient email' });
      continue;
    }
    if (isOptedOut(db, original.recipientEmail)) {
      skipped.push({ originalDraftId: original.id, reason: 'recipient opted out' });
      continue;
    }
    // Belt-and-suspenders: findFollowUpCandidates already excludes these,
    // and the DB unique index would refuse the insert below regardless.
    if (hasFollowUpForCompany(db, original.companyId)) {
      skipped.push({ originalDraftId: original.id, reason: 'already has a follow-up' });
      continue;
    }

    const role = getStoredRole(db, original.roleId);
    if (!role) {
      skipped.push({ originalDraftId: original.id, reason: 'role no longer exists' });
      continue;
    }

    try {
      const outcome = await followUpDraft(
        original.companyId,
        {
          company: role.companyName,
          title: role.title,
          location: role.location,
          apply_url: role.applyUrl,
          source_url: role.sourceUrl,
        },
        profile,
        { subject: original.subject, body: original.body },
        providers.draft,
      );

      const stored = createDraft(db, {
        companyId: original.companyId,
        roleId: original.roleId,
        subject: outcome.draft.subject,
        body: outcome.draft.body,
        followUpOf: original.id,
      });
      created.push(stored);
    } catch (error) {
      skipped.push({ originalDraftId: original.id, reason: (error as Error).message });
    }
  }

  return { checked: candidates.length, created, skipped };
}

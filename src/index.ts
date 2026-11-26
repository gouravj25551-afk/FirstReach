import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import cron from 'node-cron';
import { loadEnv } from './config/env.js';
import { createProviders } from './ai/provider-factory.js';
import { runFollowUpCheck } from './pipeline/follow-up-job.js';
import { loadProfile } from './pipeline/profile.js';
import { openDb } from './pipeline/store.js';
import { checkGmailReplies } from './send/reply-detection.js';
import { createServer } from './server.js';

async function main(): Promise<void> {
  const env = loadEnv();

  await mkdir(path.dirname(env.DB_PATH), { recursive: true });
  const db = openDb(env.DB_PATH);

  const providers = createProviders(env);
  const app = createServer({ env, providers, db });

  app.listen(env.PORT, () => {
    console.log(`niche-outreach listening on http://localhost:${env.PORT}`);
    console.log(`AI provider: ${env.AI_PROVIDER}`);
  });

  cron.schedule(env.FOLLOW_UP_CRON_SCHEDULE, () => {
    void runDailyChecks(env, providers, db);
  });
  console.log(`Follow-up check scheduled: "${env.FOLLOW_UP_CRON_SCHEDULE}"`);
}

async function runDailyChecks(
  env: ReturnType<typeof loadEnv>,
  providers: ReturnType<typeof createProviders>,
  db: ReturnType<typeof openDb>,
): Promise<void> {
  // Check replies first, in the same tick, so follow-up eligibility reflects
  // the freshest reply data. Gmail only — SMTP has no automatic check.
  if (env.SEND_PROVIDER === 'gmail' && !env.DRY_RUN) {
    try {
      const replyResult = await checkGmailReplies(db, env);
      console.log(
        `[reply check] ${replyResult.checked} thread(s) checked, ${replyResult.repliedDraftIds.length} reply/replies found, ${replyResult.cancelledFollowUpIds.length} pending follow-up(s) cancelled`,
      );
    } catch (error) {
      console.error(`[reply check] failed: ${(error as Error).message}`);
    }
  }

  try {
    const { profile } = await loadProfile(env.PROFILE_PATH);
    const result = await runFollowUpCheck(db, env, providers, profile);
    console.log(
      `[follow-up check] ${result.checked} candidate(s), ${result.created.length} follow-up draft(s) created, ${result.skipped.length} skipped`,
    );
  } catch (error) {
    console.error(`[follow-up check] failed: ${(error as Error).message}`);
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exit(1);
});

import { createInterface } from 'node:readline/promises';
import { loadEnv } from './config/env.js';
import { loadProfile } from './pipeline/profile.js';
import { openDb } from './pipeline/store.js';
import { createSendProvider } from './send/provider-factory.js';
import { buildSendPreview, sendApprovedDrafts } from './send/send-service.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const db = openDb(env.DB_PATH);
  const { profile } = await loadProfile(env.PROFILE_PATH);

  const preview = buildSendPreview(db, env, profile);

  console.log(
    `Daily cap: ${preview.capUsedToday}/${preview.capLimit} used today, ${preview.capRemainingToday} remaining.\n`,
  );

  const ready = preview.items.filter((item) => item.ready);
  const blocked = preview.items.filter((item) => !item.ready);

  if (blocked.length > 0) {
    console.log(`${blocked.length} approved draft(s) are NOT ready to send:`);
    for (const item of blocked) {
      console.log(
        `  - [${item.draftId}] ${item.companyName} — ${item.roleTitle}: ${item.blockedReason}`,
      );
    }
    console.log('');
  }

  if (ready.length === 0) {
    console.log('Nothing ready to send.');
    db.close();
    return;
  }

  const toSend = ready.slice(0, preview.capRemainingToday);
  if (toSend.length < ready.length) {
    console.log(
      `Only sending ${toSend.length} of ${ready.length} ready draft(s) — the rest would exceed today's cap.\n`,
    );
  }

  console.log(
    `About to send ${toSend.length} email(s)${env.DRY_RUN ? ' — DRY RUN, nothing will actually be sent' : ''}:\n`,
  );
  for (const item of toSend) {
    console.log(`[${item.draftId}] To: ${item.recipientEmail}`);
    console.log(`     Subject: ${item.subject}`);
  }
  console.log('');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Type "yes" to send these now: ');
  rl.close();

  if (answer.trim().toLowerCase() !== 'yes') {
    console.log('Cancelled — nothing was sent.');
    db.close();
    return;
  }

  const provider = createSendProvider(env);
  const results = await sendApprovedDrafts(
    db,
    env,
    profile,
    provider,
    toSend.map((item) => item.draftId),
  );

  console.log('');
  for (const result of results) {
    if (result.ok) {
      console.log(`[${result.draftId}] sent (message id: ${result.messageId})`);
    } else {
      console.log(`[${result.draftId}] FAILED: ${result.error}`);
    }
  }

  db.close();
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exit(1);
});

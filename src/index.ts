import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { loadEnv } from './config/env.js';
import { createProviders } from './ai/provider-factory.js';
import { openDb } from './pipeline/store.js';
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
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exit(1);
});

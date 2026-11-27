// Loads a user-maintained YC seed list (CSV or JSON — see
// yc-seed.example.csv) into the database. Run with:
//   npm run load-yc-seed -- path/to/your-seed-file.csv
// or set YC_SEED_PATH in .env and run with no argument.
import 'dotenv/config';
import { loadEnv } from '../src/config/env.js';
import { openDb } from '../src/pipeline/store.js';
import {
  loadYcSeedEntries,
  storeYcSeedCompanies,
  YcSeedFormatError,
} from '../src/yc/seed-loader.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const filePath = process.argv[2] ?? env.YC_SEED_PATH;

  if (!filePath) {
    console.error(
      'No seed file given. Pass a path (npm run load-yc-seed -- path/to/file.csv) or set YC_SEED_PATH in .env.',
    );
    process.exitCode = 1;
    return;
  }

  let entries;
  try {
    entries = await loadYcSeedEntries(filePath);
  } catch (error) {
    if (error instanceof YcSeedFormatError) {
      console.error(`Seed file problem: ${error.message}`);
    } else {
      console.error(`Could not read "${filePath}": ${(error as Error).message}`);
    }
    process.exitCode = 1;
    return;
  }

  const db = openDb(env.DB_PATH);
  const result = storeYcSeedCompanies(db, entries);
  db.close();

  console.log(`Stored ${result.storedCount} of ${entries.length} companies from ${filePath}.`);
  for (const { entry, reason } of result.skipped) {
    console.log(`  Skipped "${entry.name}": ${reason}`);
  }
}

main();

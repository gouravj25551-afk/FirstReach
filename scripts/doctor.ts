// `npm run doctor` — checks the local setup is sane before you try to run
// anything for real. Never prints a secret value, only presence/absence.
import 'dotenv/config';
import { runDoctor, type CheckStatus } from '../src/doctor/checks.js';

const ICONS: Record<CheckStatus, string> = { pass: '✓', warn: '!', fail: '✗' };

async function main(): Promise<void> {
  const results = await runDoctor();

  for (const result of results) {
    console.log(`${ICONS[result.status]} ${result.name}: ${result.detail}`);
  }

  const failures = results.filter((r) => r.status === 'fail');
  const warnings = results.filter((r) => r.status === 'warn');
  console.log(
    `\n${results.length - failures.length - warnings.length} passed, ${warnings.length} warning(s), ${failures.length} failed.`,
  );

  process.exitCode = failures.length > 0 ? 1 : 0;
}

main();

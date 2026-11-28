import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { constants as fsConstants } from 'node:fs';
import { loadEnv, type Env } from '../config/env.js';
import { openDb } from '../pipeline/store.js';

export type CheckStatus = 'pass' | 'fail' | 'warn';

export interface CheckResult {
  name: string;
  status: CheckStatus;
  /** Never a secret value — only presence/absence, counts, or config names. */
  detail: string;
}

export interface DoctorOptions {
  /** Defaults to process.env — overridable for tests. */
  source?: NodeJS.ProcessEnv;
  /** Defaults to process.version — overridable for tests. */
  nodeVersion?: string;
}

const MIN_NODE_MAJOR = 20;

function checkNodeVersion(nodeVersion: string): CheckResult {
  const major = Number(nodeVersion.replace(/^v/, '').split('.')[0]);
  if (Number.isNaN(major)) {
    return { name: 'Node version', status: 'fail', detail: `Could not parse "${nodeVersion}".` };
  }
  return major >= MIN_NODE_MAJOR
    ? {
        name: 'Node version',
        status: 'pass',
        detail: `${nodeVersion} (>= ${MIN_NODE_MAJOR} required)`,
      }
    : {
        name: 'Node version',
        status: 'fail',
        detail: `${nodeVersion} — this project requires Node ${MIN_NODE_MAJOR} or later.`,
      };
}

function checkAiProvider(env: Env): CheckResult {
  if (env.AI_PROVIDER === 'claude-code') {
    return {
      name: 'AI provider',
      status: 'pass',
      detail: 'claude-code — no API key needed (answered via /niche-* skills).',
    };
  }
  return env.AI_API_KEY
    ? { name: 'AI provider', status: 'pass', detail: 'anthropic — AI_API_KEY is set.' }
    : {
        name: 'AI provider',
        status: 'fail',
        detail: 'anthropic — AI_API_KEY is not set. Set it, or switch AI_PROVIDER=claude-code.',
      };
}

function checkOptionalPair(
  label: string,
  a: string | undefined,
  b: string | undefined,
): CheckResult {
  if (a && b) return { name: label, status: 'pass', detail: 'Both values set.' };
  if (!a && !b)
    return {
      name: label,
      status: 'warn',
      detail: 'Not set — the feature that needs it will be skipped, not an error.',
    };
  return { name: label, status: 'fail', detail: 'Only one of the pair is set — both or neither.' };
}

function checkOptionalKey(label: string, value: string | undefined): CheckResult {
  return value
    ? { name: label, status: 'pass', detail: 'Set.' }
    : {
        name: label,
        status: 'warn',
        detail: 'Not set — this check will be skipped, not an error.',
      };
}

function checkDryRun(env: Env): CheckResult {
  return {
    name: 'DRY_RUN',
    status: env.DRY_RUN ? 'pass' : 'warn',
    detail: env.DRY_RUN
      ? 'true — sends print the composed email instead of actually sending.'
      : 'false — a confirmed send will really go out. Make sure that is intended.',
  };
}

function checkSendProvider(env: Env): CheckResult {
  if (env.SEND_PROVIDER === 'gmail') {
    const hasAll =
      env.GMAIL_CLIENT_ID &&
      env.GMAIL_CLIENT_SECRET &&
      env.GMAIL_REDIRECT_URI &&
      env.GMAIL_REFRESH_TOKEN;
    return hasAll
      ? {
          name: 'Send provider (gmail)',
          status: 'pass',
          detail: 'All four Gmail OAuth values are set.',
        }
      : {
          name: 'Send provider (gmail)',
          status: 'fail',
          detail:
            'SEND_PROVIDER=gmail but one or more of GMAIL_CLIENT_ID/SECRET/REDIRECT_URI/REFRESH_TOKEN is missing.',
        };
  }
  const hasAll = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS;
  return hasAll
    ? { name: 'Send provider (smtp)', status: 'pass', detail: 'SMTP_HOST/USER/PASS are set.' }
    : {
        name: 'Send provider (smtp)',
        status: 'warn',
        detail:
          'SMTP_HOST/USER/PASS not fully set — sending will fail until they are (fine if you only use DRY_RUN).',
      };
}

async function checkDatabase(dbPath: string): Promise<CheckResult> {
  try {
    const db = openDb(dbPath);
    db.prepare('SELECT 1').get();
    db.close();
    return { name: 'Database', status: 'pass', detail: `Opened and migrated "${dbPath}" cleanly.` };
  } catch (error) {
    return {
      name: 'Database',
      status: 'fail',
      detail: `Could not open/migrate "${dbPath}": ${(error as Error).message}`,
    };
  }
}

async function checkQueueDir(env: Env): Promise<CheckResult> {
  if (env.AI_PROVIDER !== 'claude-code') {
    return {
      name: 'Claude Code queue folder',
      status: 'pass',
      detail: 'Not used (AI_PROVIDER is not claude-code).',
    };
  }

  const probePath = path.join(env.AI_QUEUE_DIR, `.doctor-probe-${Date.now()}`);
  try {
    await mkdir(env.AI_QUEUE_DIR, { recursive: true });
    await writeFile(probePath, 'ok', 'utf8');
    await access(probePath, fsConstants.W_OK);
    await rm(probePath);
    return {
      name: 'Claude Code queue folder',
      status: 'pass',
      detail: `"${env.AI_QUEUE_DIR}" is writable.`,
    };
  } catch (error) {
    return {
      name: 'Claude Code queue folder',
      status: 'fail',
      detail: `"${env.AI_QUEUE_DIR}" is not writable: ${(error as Error).message}`,
    };
  }
}

export async function runDoctor(options: DoctorOptions = {}): Promise<CheckResult[]> {
  const source = options.source ?? process.env;
  const nodeVersion = options.nodeVersion ?? process.version;

  const results: CheckResult[] = [checkNodeVersion(nodeVersion)];

  let env: Env;
  try {
    env = loadEnv(source);
  } catch (error) {
    results.push({
      name: 'Environment configuration',
      status: 'fail',
      detail: (error as Error).message,
    });
    return results;
  }
  results.push({ name: 'Environment configuration', status: 'pass', detail: 'Parsed cleanly.' });

  results.push(checkAiProvider(env));
  results.push(checkDryRun(env));
  results.push(
    checkOptionalPair(
      'Google Programmable Search',
      env.GOOGLE_SEARCH_API_KEY,
      env.GOOGLE_SEARCH_ENGINE_ID,
    ),
  );
  results.push(checkOptionalKey('Hunter contact finder', env.HUNTER_API_KEY));
  results.push(checkOptionalKey('Apollo contact finder', env.APOLLO_API_KEY));
  results.push(checkSendProvider(env));
  results.push(await checkDatabase(env.DB_PATH));
  results.push(await checkQueueDir(env));

  return results;
}

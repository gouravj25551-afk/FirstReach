import { afterEach, describe, expect, it } from 'vitest';
import { rm } from 'node:fs/promises';
import { runDoctor } from '../../src/doctor/checks.js';

const DB_PATH = './data/doctor-test.sqlite';
const QUEUE_DIR = './data/doctor-test-queue';

function baseEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    DB_PATH,
    AI_QUEUE_DIR: QUEUE_DIR,
    ...overrides,
  };
}

afterEach(async () => {
  await rm(DB_PATH, { force: true });
  await rm(`${DB_PATH}-wal`, { force: true });
  await rm(`${DB_PATH}-shm`, { force: true });
  await rm(QUEUE_DIR, { recursive: true, force: true });
});

function find(results: Awaited<ReturnType<typeof runDoctor>>, name: string) {
  return results.find((r) => r.name === name);
}

describe('runDoctor', () => {
  it('fails Node version when below the minimum, without needing a real env', async () => {
    const results = await runDoctor({ source: baseEnv(), nodeVersion: 'v18.19.0' });
    expect(find(results, 'Node version')?.status).toBe('fail');
  });

  it('passes Node version when at or above the minimum', async () => {
    const results = await runDoctor({ source: baseEnv(), nodeVersion: 'v20.11.0' });
    expect(find(results, 'Node version')?.status).toBe('pass');
  });

  it('fails Environment configuration on an invalid value, and stops there', async () => {
    const results = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'not-a-real-provider' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(results, 'Environment configuration')?.status).toBe('fail');
    expect(results).toHaveLength(2); // Node version + the failed config check, nothing after
  });

  it('fails AI provider when anthropic is selected with no key', async () => {
    const results = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'anthropic' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(results, 'AI provider')?.status).toBe('fail');
  });

  it('passes AI provider for claude-code with no key needed', async () => {
    const results = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'claude-code' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(results, 'AI provider')?.status).toBe('pass');
  });

  it('never includes a secret value in any detail string', async () => {
    const results = await runDoctor({
      source: baseEnv({
        AI_PROVIDER: 'anthropic',
        AI_API_KEY: 'sk-super-secret-value-should-never-appear',
        HUNTER_API_KEY: 'hunter-secret-value',
      }),
      nodeVersion: 'v20.11.0',
    });
    const allDetail = results.map((r) => r.detail).join(' ');
    expect(allDetail).not.toContain('sk-super-secret-value-should-never-appear');
    expect(allDetail).not.toContain('hunter-secret-value');
  });

  it('warns (not fails) on DRY_RUN=false — a legitimate state, just worth flagging', async () => {
    const results = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'claude-code', DRY_RUN: 'false' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(results, 'DRY_RUN')?.status).toBe('warn');
  });

  it('passes the database check by actually opening and migrating the DB file', async () => {
    const results = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'claude-code' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(results, 'Database')?.status).toBe('pass');
  });

  it('checks the queue folder is writable only when AI_PROVIDER is claude-code', async () => {
    const claudeCode = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'claude-code' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(claudeCode, 'Claude Code queue folder')?.status).toBe('pass');

    const anthropic = await runDoctor({
      source: baseEnv({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' }),
      nodeVersion: 'v20.11.0',
    });
    expect(find(anthropic, 'Claude Code queue folder')?.detail).toMatch(/Not used/);
  });
});

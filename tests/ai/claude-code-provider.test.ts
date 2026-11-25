import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ClaudeCodeProvider } from '../../src/ai/claude-code-provider.js';
import { requestPathFor, responsePathFor } from '../../src/ai/queue.js';

let queueDir: string;

beforeEach(async () => {
  queueDir = await mkdtemp(path.join(os.tmpdir(), 'niche-outreach-cc-'));
});

afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true });
});

const PlanSchema = z.object({ queries: z.array(z.string()) });

describe('ClaudeCodeProvider', () => {
  it('writes a request, then validates and returns the response a skill drops in', async () => {
    const provider = new ClaudeCodeProvider(queueDir, { pollIntervalMs: 20, timeoutMs: 2000 });

    const completion = provider.complete({
      stage: 'plan',
      jobId: 'plan-xyz',
      prompt: 'Find queries for fintech internships in Bangalore',
      schema: PlanSchema,
      responseSchemaDescription: '{ queries: string[] }',
      context: { niche: 'fintech internships', location: 'Bangalore' },
    });

    // Give the provider a moment to write the request, then simulate the
    // /niche-plan skill reading it and answering — exactly what a human
    // running the skill in another terminal would do.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const requestRaw = await readFile(requestPathFor(queueDir, 'plan', 'plan-xyz'), 'utf8');
    const request = JSON.parse(requestRaw);
    expect(request.context).toEqual({ niche: 'fintech internships', location: 'Bangalore' });

    await writeFile(
      responsePathFor(queueDir, 'plan', 'plan-xyz'),
      JSON.stringify({ jobId: 'plan-xyz', data: { queries: ['fintech internship Bangalore'] } }),
      'utf8',
    );

    const result = await completion;
    expect(result.data).toEqual({ queries: ['fintech internship Bangalore'] });
    expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
  });

  it('rejects a response that does not match the expected schema', async () => {
    const provider = new ClaudeCodeProvider(queueDir, { pollIntervalMs: 20, timeoutMs: 2000 });

    const completion = provider.complete({
      stage: 'plan',
      jobId: 'plan-bad',
      prompt: 'Find queries',
      schema: PlanSchema,
      responseSchemaDescription: '{ queries: string[] }',
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    await writeFile(
      responsePathFor(queueDir, 'plan', 'plan-bad'),
      JSON.stringify({ jobId: 'plan-bad', data: { wrongKey: true } }),
      'utf8',
    );

    await expect(completion).rejects.toThrow(/did not match the expected shape/);
  });

  it('times out when no skill answers in time', async () => {
    const provider = new ClaudeCodeProvider(queueDir, { pollIntervalMs: 20, timeoutMs: 100 });

    await expect(
      provider.complete({
        stage: 'plan',
        jobId: 'plan-never',
        prompt: 'Find queries',
        schema: PlanSchema,
        responseSchemaDescription: '{ queries: string[] }',
      }),
    ).rejects.toThrow(/Timed out/);
  });
});

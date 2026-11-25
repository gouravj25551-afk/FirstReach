import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  QueueTimeoutError,
  responsePathFor,
  waitForQueueResponse,
  writeQueueRequest,
} from '../../src/ai/queue.js';

let queueDir: string;

beforeEach(async () => {
  queueDir = await mkdtemp(path.join(os.tmpdir(), 'niche-outreach-queue-'));
});

afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true });
});

describe('queue round trip', () => {
  it('writes a request envelope with the right responsePath and metadata', async () => {
    const envelope = await writeQueueRequest(queueDir, {
      jobId: 'plan-abc',
      stage: 'plan',
      prompt: 'find 3-5 queries',
      responseSchemaDescription: '{ queries: string[] }',
      context: { niche: 'fintech internships', location: 'Bangalore' },
    });

    expect(envelope.responsePath).toBe(responsePathFor(queueDir, 'plan', 'plan-abc'));
    expect(envelope.createdAt).toBeTruthy();
    expect(envelope.context).toEqual({ niche: 'fintech internships', location: 'Bangalore' });
  });

  it('resolves once a response file is dropped in, simulating the /niche-plan skill', async () => {
    await writeQueueRequest(queueDir, {
      jobId: 'plan-1',
      stage: 'plan',
      prompt: 'find queries',
      responseSchemaDescription: '{ queries: string[] }',
    });

    const waitPromise = waitForQueueResponse(queueDir, 'plan', 'plan-1', { pollIntervalMs: 20 });

    // Simulate the human/skill answering shortly after the pipeline starts polling.
    setTimeout(() => {
      void writeFile(
        responsePathFor(queueDir, 'plan', 'plan-1'),
        JSON.stringify({ jobId: 'plan-1', data: { queries: ['fintech internship Bangalore'] } }),
        'utf8',
      );
    }, 60);

    const data = await waitPromise;
    expect(data).toEqual({ queries: ['fintech internship Bangalore'] });
  });

  it('ignores a response written for a different jobId', async () => {
    await mkdir(path.join(queueDir, 'plan'), { recursive: true });
    await writeFile(
      responsePathFor(queueDir, 'plan', 'plan-1'),
      JSON.stringify({ jobId: 'some-other-job', data: { queries: ['wrong'] } }),
      'utf8',
    );

    await expect(
      waitForQueueResponse(queueDir, 'plan', 'plan-1', { timeoutMs: 150, pollIntervalMs: 20 }),
    ).rejects.toThrow(QueueTimeoutError);
  });

  it('times out with a clear error when nobody answers', async () => {
    await expect(
      waitForQueueResponse(queueDir, 'plan', 'never-answered', {
        timeoutMs: 100,
        pollIntervalMs: 20,
      }),
    ).rejects.toThrow(/Timed out/);
  });
});

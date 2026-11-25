import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Stage } from './types.js';

export interface QueueRequestEnvelope {
  jobId: string;
  stage: Stage;
  createdAt: string;
  prompt: string;
  responseSchemaDescription: string;
  responsePath: string;
  context?: Record<string, unknown>;
}

export interface QueueResponseEnvelope {
  jobId: string;
  data: unknown;
}

export interface QueueWaitOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export class QueueTimeoutError extends Error {}

export function requestPathFor(queueDir: string, stage: Stage, jobId: string): string {
  return path.join(queueDir, stage, `${jobId}.request.json`);
}

export function responsePathFor(queueDir: string, stage: Stage, jobId: string): string {
  return path.join(queueDir, stage, `${jobId}.response.json`);
}

export async function writeQueueRequest(
  queueDir: string,
  envelope: Pick<
    QueueRequestEnvelope,
    'jobId' | 'stage' | 'prompt' | 'responseSchemaDescription' | 'context'
  >,
): Promise<QueueRequestEnvelope> {
  const stageDir = path.join(queueDir, envelope.stage);
  await mkdir(stageDir, { recursive: true });

  const full: QueueRequestEnvelope = {
    ...envelope,
    createdAt: new Date().toISOString(),
    responsePath: responsePathFor(queueDir, envelope.stage, envelope.jobId),
  };

  await writeFile(
    requestPathFor(queueDir, envelope.stage, envelope.jobId),
    JSON.stringify(full, null, 2),
    'utf8',
  );
  return full;
}

/**
 * Polls for a response file written by a human (or the matching Claude Code
 * skill) answering a queued request. Resolves with the raw `data` payload —
 * schema validation happens one layer up, where the caller has the Zod schema.
 */
export async function waitForQueueResponse(
  queueDir: string,
  stage: Stage,
  jobId: string,
  options: QueueWaitOptions = {},
): Promise<unknown> {
  const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
  const pollIntervalMs = options.pollIntervalMs ?? 2000;
  const responseFile = responsePathFor(queueDir, stage, jobId);
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const parsed = await tryReadResponse(responseFile);
    if (parsed && parsed.jobId === jobId) {
      return parsed.data;
    }
    await sleep(pollIntervalMs);
  }

  throw new QueueTimeoutError(
    `Timed out after ${timeoutMs}ms waiting for a response to ${stage} job "${jobId}" ` +
      `at ${responseFile}. Run the matching Claude Code skill to answer it.`,
  );
}

async function tryReadResponse(responseFile: string): Promise<QueueResponseEnvelope | null> {
  try {
    const raw = await readFile(responseFile, 'utf8');
    return JSON.parse(raw) as QueueResponseEnvelope;
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    // Not written yet, or caught mid-write (partial JSON) — both mean "keep waiting".
    if (err.code === 'ENOENT' || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

export async function clearQueueJob(queueDir: string, stage: Stage, jobId: string): Promise<void> {
  await rm(requestPathFor(queueDir, stage, jobId), { force: true });
  await rm(responsePathFor(queueDir, stage, jobId), { force: true });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

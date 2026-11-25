import type { AiProvider, CompletionRequest, CompletionResult } from './types.js';
import { waitForQueueResponse, writeQueueRequest, type QueueWaitOptions } from './queue.js';

/**
 * No-API-key provider: writes the prompt to a queue folder and waits for a
 * human (via the matching /niche-* Claude Code skill, running on their own
 * subscription) to drop a response file in the same place. Same stages, same
 * validation — just a different "model" answering the prompt.
 */
export class ClaudeCodeProvider implements AiProvider {
  readonly name = 'claude-code';
  private readonly queueDir: string;
  private readonly waitOptions: QueueWaitOptions;

  constructor(queueDir: string, waitOptions: QueueWaitOptions = {}) {
    this.queueDir = queueDir;
    this.waitOptions = waitOptions;
  }

  async complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> {
    await writeQueueRequest(this.queueDir, {
      jobId: request.jobId,
      stage: request.stage,
      prompt: request.prompt,
      responseSchemaDescription: request.responseSchemaDescription,
      context: request.context,
    });

    const raw = await waitForQueueResponse(
      this.queueDir,
      request.stage,
      request.jobId,
      this.waitOptions,
    );

    const result = request.schema.safeParse(raw);
    if (!result.success) {
      throw new Error(
        `Claude Code response for ${request.stage} job "${request.jobId}" did not match the ` +
          `expected shape: ${result.error.message}`,
      );
    }

    return {
      data: result.data,
      // No API call was made — this run cost nothing against an API key.
      usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    };
  }
}

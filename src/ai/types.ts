import type { z } from 'zod';

export type Stage = 'plan' | 'extract' | 'draft';

export interface CompletionUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
}

export interface CompletionRequest<T> {
  /** Which pipeline stage this call belongs to — drives queue routing for claude-code. */
  stage: Stage;
  /** Stable id for this unit of work, used to match request/response files. */
  jobId: string;
  /** Full natural-language instructions, including the desired output shape. */
  prompt: string;
  /** Validates the top-level JSON the AI returns. */
  schema: z.ZodType<T>;
  /** Human-readable description of the expected JSON shape, shown to the person answering the queue request. */
  responseSchemaDescription: string;
  /** Extra stage-specific data a human/skill answering the request needs (e.g. niche, location, fetched pages). */
  context?: Record<string, unknown>;
  /** Which model to use, when the provider supports choosing one (e.g. a cheaper model for extraction). */
  model?: string;
}

export interface CompletionResult<T> {
  data: T;
  usage: CompletionUsage;
}

export interface AiProvider {
  readonly name: string;
  complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>>;
}

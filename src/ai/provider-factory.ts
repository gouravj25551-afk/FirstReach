import type { Env } from '../config/env.js';
import { AnthropicProvider } from './anthropic-provider.js';
import { ClaudeCodeProvider } from './claude-code-provider.js';
import type { AiProvider } from './types.js';

export interface Providers {
  /** Used for the "plan" stage — a handful of search queries, cheap either way. */
  plan: AiProvider;
  /** Used for "extract" — runs once per fetched page, so a cheaper model pays off if configured. */
  extract: AiProvider;
  /** Used for "draft" — worth spending on a stronger model if configured, since quality matters most here. */
  draft: AiProvider;
}

function buildProvider(env: Env, model: string): AiProvider {
  if (env.AI_PROVIDER === 'claude-code') {
    return new ClaudeCodeProvider(env.AI_QUEUE_DIR, {
      timeoutMs: env.AI_QUEUE_TIMEOUT_MS,
      pollIntervalMs: env.AI_QUEUE_POLL_INTERVAL_MS,
    });
  }

  if (!env.AI_API_KEY) {
    throw new Error('AI_API_KEY is required when AI_PROVIDER=anthropic. Set it in .env.');
  }
  return new AnthropicProvider(env.AI_API_KEY, model);
}

/**
 * Builds one provider per AI stage. For the API-key path, AI_MODEL_EXTRACT /
 * AI_MODEL_DRAFT let the user use a cheaper model for extraction and a
 * stronger one for drafting; unset falls back to AI_MODEL for everything.
 * The claude-code provider ignores model choice entirely — the model is
 * whatever the user's own Claude Code session is running.
 */
export function createProviders(env: Env): Providers {
  const extractModel = env.AI_MODEL_EXTRACT ?? env.AI_MODEL;
  const draftModel = env.AI_MODEL_DRAFT ?? env.AI_MODEL;

  return {
    plan: buildProvider(env, env.AI_MODEL),
    extract: buildProvider(env, extractModel),
    draft: buildProvider(env, draftModel),
  };
}

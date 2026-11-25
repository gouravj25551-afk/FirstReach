import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const createMock = vi.fn();

class FakeAnthropic {
  messages = { create: createMock };
}

vi.mock('@anthropic-ai/sdk', () => ({
  default: FakeAnthropic,
}));

const { AnthropicProvider } = await import('../../src/ai/anthropic-provider.js');

beforeEach(() => {
  createMock.mockReset();
});

const QuerySchema = z.object({ queries: z.array(z.string()) });

describe('AnthropicProvider', () => {
  it('parses a plain JSON response and computes usage/cost from the rates table', async () => {
    createMock.mockResolvedValue({
      content: [{ type: 'text', text: '{"queries":["a","b"]}' }],
      usage: { input_tokens: 100, output_tokens: 50 },
    });

    const provider = new AnthropicProvider('test-key', 'claude-sonnet-4-5');
    const result = await provider.complete({
      stage: 'plan',
      jobId: 'plan-1',
      prompt: 'find queries',
      schema: QuerySchema,
      responseSchemaDescription: '{ queries: string[] }',
    });

    expect(result.data).toEqual({ queries: ['a', 'b'] });
    expect(result.usage.inputTokens).toBe(100);
    expect(result.usage.outputTokens).toBe(50);
    expect(result.usage.costUsd).toBeCloseTo((100 * 3 + 50 * 15) / 1_000_000, 10);
  });

  it('strips markdown code fences before parsing', async () => {
    createMock.mockResolvedValue({
      content: [{ type: 'text', text: '```json\n{"queries":["a"]}\n```' }],
      usage: { input_tokens: 10, output_tokens: 5 },
    });

    const provider = new AnthropicProvider('test-key', 'claude-sonnet-4-5');
    const result = await provider.complete({
      stage: 'plan',
      jobId: 'plan-2',
      prompt: 'find queries',
      schema: QuerySchema,
      responseSchemaDescription: '{ queries: string[] }',
    });

    expect(result.data).toEqual({ queries: ['a'] });
  });

  it('throws a clear error when the response is not valid JSON', async () => {
    createMock.mockResolvedValue({
      content: [{ type: 'text', text: 'definitely not json' }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });

    const provider = new AnthropicProvider('test-key', 'claude-sonnet-4-5');
    await expect(
      provider.complete({
        stage: 'plan',
        jobId: 'plan-3',
        prompt: 'find queries',
        schema: QuerySchema,
        responseSchemaDescription: '{ queries: string[] }',
      }),
    ).rejects.toThrow(/was not valid JSON/);
  });

  it('throws a clear error when JSON does not match the expected schema', async () => {
    createMock.mockResolvedValue({
      content: [{ type: 'text', text: '{"wrong":1}' }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });

    const provider = new AnthropicProvider('test-key', 'claude-sonnet-4-5');
    await expect(
      provider.complete({
        stage: 'plan',
        jobId: 'plan-4',
        prompt: 'find queries',
        schema: QuerySchema,
        responseSchemaDescription: '{ queries: string[] }',
      }),
    ).rejects.toThrow(/did not match the expected shape/);
  });

  it('reports a null cost for an unknown model instead of guessing', async () => {
    createMock.mockResolvedValue({
      content: [{ type: 'text', text: '{"queries":["a"]}' }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });

    const provider = new AnthropicProvider('test-key', 'some-future-model');
    const result = await provider.complete({
      stage: 'plan',
      jobId: 'plan-5',
      prompt: 'find queries',
      schema: QuerySchema,
      responseSchemaDescription: '{ queries: string[] }',
    });

    expect(result.usage.costUsd).toBeNull();
  });
});

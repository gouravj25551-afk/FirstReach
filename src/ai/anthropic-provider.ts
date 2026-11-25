import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, CompletionRequest, CompletionResult } from './types.js';
import { estimateCostUsd } from './rates.js';

const JSON_ONLY_INSTRUCTIONS =
  '\n\nRespond with ONLY valid JSON matching the shape described above. ' +
  'No markdown code fences, no commentary before or after the JSON.';

function extractJsonText(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced?.[1] ?? text).trim();
}

export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;
  private readonly defaultModel: string;

  constructor(apiKey: string, defaultModel: string) {
    this.client = new Anthropic({ apiKey });
    this.defaultModel = defaultModel;
  }

  async complete<T>(request: CompletionRequest<T>): Promise<CompletionResult<T>> {
    const model = request.model ?? this.defaultModel;
    const response = await this.client.messages.create({
      model,
      max_tokens: 4096,
      messages: [{ role: 'user', content: request.prompt + JSON_ONLY_INSTRUCTIONS }],
    });

    const textBlock = response.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error(`Anthropic response for stage "${request.stage}" contained no text block`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(extractJsonText(textBlock.text));
    } catch (cause) {
      throw new Error(
        `Anthropic response for stage "${request.stage}" was not valid JSON: ${(cause as Error).message}`,
      );
    }

    const result = request.schema.safeParse(parsed);
    if (!result.success) {
      throw new Error(
        `Anthropic response for stage "${request.stage}" did not match the expected shape: ${result.error.message}`,
      );
    }

    const inputTokens = response.usage.input_tokens;
    const outputTokens = response.usage.output_tokens;

    return {
      data: result.data,
      usage: {
        inputTokens,
        outputTokens,
        costUsd: estimateCostUsd(model, inputTokens, outputTokens),
      },
    };
  }
}

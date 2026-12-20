import { z } from 'zod';
import { buildReviewPrompt, REVIEW_SYSTEM_PROMPT } from '../review/prompt.js';
import { categorySchema, riskLevelSchema, severitySchema } from '../review/schema.js';
import type { ProviderSettings } from '../config/provider.js';
import type { ReviewInput, ReviewProvider } from './provider.js';
import { parseReviewText } from './chat.js';
import { ProviderError } from './errors.js';
import { normalizeFetchError, postJson } from './http.js';
import { executeChat, requestOptions, type ReviewRequestOptions } from './runtime.js';
import { tokenCounts } from './usage.js';

const endpoint = 'https://api.anthropic.com/v1/messages';

// Use the supported JSON Schema subset on the wire. Local Zod validation still
// enforces positive line numbers and nonempty strings after trimming.
function objectSchema(properties: Record<string, unknown>) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}
const text = { type: 'string' };
const format = {
  type: 'json_schema',
  schema: objectSchema({
    summary: text,
    riskLevel: { type: 'string', enum: riskLevelSchema.options },
    findings: {
      type: 'array',
      items: objectSchema({
        severity: { type: 'string', enum: severitySchema.options },
        category: { type: 'string', enum: categorySchema.options },
        title: text,
        file: text,
        line: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
        explanation: text,
        recommendation: text,
      }),
    },
  }),
};

const message = z.object({
  stop_reason: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

function parseMessage(response: unknown) {
  const parsed = message.safeParse(response);
  if (!parsed.success)
    throw new ProviderError('invalid_response', 'Anthropic returned an invalid message.');
  const { content, stop_reason: stop } = parsed.data;
  if (stop === 'max_tokens')
    throw new ProviderError('output_truncated', 'Anthropic reached the output token limit.');
  if (stop === 'model_context_window_exceeded')
    throw new ProviderError(
      'context_exceeded',
      'Anthropic reached the context limit. Reduce the batch size.',
    );
  if (stop === 'refusal') throw new ProviderError('refused', 'Anthropic refused the review.');
  if (stop !== 'end_turn')
    throw new ProviderError('invalid_response', 'Anthropic did not complete the review.');
  const blocks = content.filter(
    (block) => block.type !== 'thinking' && block.type !== 'redacted_thinking',
  );
  if (blocks.length !== 1 || blocks[0].type !== 'text')
    throw new ProviderError('invalid_response', 'Expected one Anthropic review text block.');
  return parseReviewText(blocks[0].text);
}

function normalizeAnthropicError(error: unknown) {
  const { status, code } = (error ?? {}) as { status?: number; code?: unknown };
  if (status === 402)
    return new ProviderError('quota', 'Anthropic billing error. Check account payment details.');
  if (status === 504 || (status === 500 && code === 'timeout_error'))
    return new ProviderError('timeout', 'Anthropic review request timed out.');
  return normalizeFetchError('Anthropic', error);
}

function messageUsage(response: unknown) {
  const usage = (response as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage) return;
  return tokenCounts({
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cachedInputTokens: usage.cache_read_input_tokens,
    cacheWriteTokens: usage.cache_creation_input_tokens,
  });
}

export class AnthropicReviewProvider implements ReviewProvider {
  private readonly options: ReturnType<typeof requestOptions>;
  private readonly model: string;
  private readonly structured: boolean;
  private readonly headers: Record<string, string>;

  constructor(settings: ProviderSettings, apiKey?: string, options: ReviewRequestOptions = {}) {
    if (!apiKey?.trim() || /[^!-~]/.test(apiKey))
      throw new ProviderError(
        'configuration',
        'ANTHROPIC_API_KEY (Action anthropic-api-key) is required.',
      );
    if (!settings.model?.trim())
      throw new ProviderError('configuration', 'Anthropic requires an explicit model ID.');
    if (settings.baseUrl || settings.authMode || settings.tokenParameter || settings.temperature)
      throw new ProviderError(
        'configuration',
        'Gateway options require provider openai-compatible.',
      );
    const mode = settings.responseFormat ?? 'json-schema';
    if (mode !== 'json-schema' && mode !== 'prompt')
      throw new ProviderError(
        'configuration',
        'Anthropic response-format must be json-schema or prompt.',
      );
    this.model = settings.model.trim();
    this.options = requestOptions(options);
    this.structured = mode === 'json-schema';
    this.headers = {
      'content-type': 'application/json',
      'anthropic-version': '2026-10-21',
      'x-api-key': apiKey,
    };
  }

  async review(input: ReviewInput) {
    const prompt = buildReviewPrompt(
      input.pullRequest,
      input.batch,
      input.reviewRules,
      input.reviewBudget,
    );
    const body = JSON.stringify({
      model: this.model,
      system: REVIEW_SYSTEM_PROMPT,
      max_tokens: this.options.maxCompletionTokens,
      messages: [{ role: 'user', content: prompt }],
      ...(this.structured && { output_config: { format } }),
    });
    return executeChat(
      'anthropic',
      this.model,
      this.options,
      () => postJson(endpoint, this.headers, body, this.options.timeoutMs),
      normalizeAnthropicError,
      parseMessage,
      messageUsage,
    );
  }
}

import OpenAI from 'openai';

import type { ReviewResult } from '../types.js';
import { executeChat, requestOptions, type ReviewRequestOptions } from './runtime.js';
import { httpError, ProviderError } from './errors.js';
import { chatMessages, parseCompletion } from './chat.js';
import type { ReviewInput, ReviewProvider } from './provider.js';

export { retry, isRetryable } from '../shared/retry.js';

export interface OpenAiReviewOptions extends ReviewRequestOptions {
  onUsage?: (usage: OpenAI.Completions.CompletionUsage) => void;
}

const GPT_6_LUNA = 'gpt-6-luna';
export const DEFAULT_MODEL = GPT_6_LUNA;

export class OpenAiReviewProvider implements ReviewProvider {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly options: ReturnType<typeof requestOptions>;
  private readonly onUsage?: OpenAiReviewOptions['onUsage'];

  constructor(
    apiKey: string,
    model = DEFAULT_MODEL,
    client?: OpenAI,
    options: OpenAiReviewOptions = {},
  ) {
    this.client = client ?? new OpenAI({ apiKey, maxRetries: 0, logLevel: 'off' });
    this.model = model;
    this.options = requestOptions(options);
    this.onUsage = options.onUsage;
  }

  async review(input: ReviewInput): Promise<ReviewResult> {
    const messages = chatMessages(input);
    return executeChat(
      'openai',
      this.model,
      this.options,
      () =>
        this.client.chat.completions.create(
          {
            model: this.model,
            // Luna defaults to medium reasoning, which rejects temperature.
            ...(this.model === GPT_6_LUNA && { reasoning_effort: 'none' as const }),
            temperature: 0,
            response_format: { type: 'json_object' },
            max_completion_tokens: this.options.maxCompletionTokens,
            messages,
          },
          // Override even injected clients so SDK retries cannot multiply our retry limit.
          { maxRetries: 0, timeout: this.options.timeoutMs, fetchOptions: { redirect: 'manual' } },
        ),
      normalizeOpenAiError,
      (response) => {
        if (response.usage) this.onUsage?.(response.usage);
        return parseCompletion(response, false);
      },
      undefined,
      input.batchNumber,
    );
  }
}

export function normalizeOpenAiError(error: unknown): ProviderError {
  if (error instanceof OpenAI.APIConnectionTimeoutError)
    return new ProviderError(
      'timeout',
      'OpenAI review request timed out. Retry later or raise timeoutMs.',
    );
  if (error instanceof OpenAI.APIConnectionError)
    return new ProviderError('connection', 'OpenAI connection failed.');
  const candidate = (error ?? {}) as { status?: number; code?: string };
  if (candidate.status === 401)
    return new ProviderError(
      'authentication',
      'OpenAI authentication failed. Check OPENAI_API_KEY.',
    );
  return httpError('OpenAI', candidate.status, candidate.code);
}

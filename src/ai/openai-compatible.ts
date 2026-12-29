import { gatewayFormat } from './structured.js';
import { URL } from 'node:url';
import { z } from 'zod';
import type { ProviderSettings } from '../config/provider.js';
import type { ReviewInput, ReviewProvider } from './provider.js';
import { chatMessages, parseCompletion } from './chat.js';
import { executeChat, requestOptions, type ReviewRequestOptions } from './runtime.js';
import { normalizeFetchError, postJson } from './http.js';
import { ProviderError } from './errors.js';

const capabilities = z.object({
  model: z.string().trim().min(1),
  authMode: z.enum(['bearer', 'none']).default('bearer'),
  responseFormat: z.enum(['json-object', 'json-schema', 'prompt']).default('json-object'),
  tokenParameter: z.enum(['max_tokens', 'max_completion_tokens']).default('max_tokens'),
  reasoningEffort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  temperature: z.enum(['0', 'omit']).default('omit'),
});

function chatEndpoint(baseUrl?: string) {
  let url: URL;
  try {
    url = new URL(baseUrl ?? '');
  } catch {
    throw new ProviderError('configuration', 'A valid base-url is required for openai-compatible.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    /[?#]/.test(url.href)
  ) {
    throw new ProviderError(
      'configuration',
      'Use an HTTPS base-url without credentials, query or fragment. HTTP is allowed only on loopback.',
    );
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  return url.href;
}

export class OpenAiCompatibleReviewProvider implements ReviewProvider {
  private readonly options: ReturnType<typeof requestOptions>;
  private readonly endpoint: string;
  private readonly config: z.infer<typeof capabilities>;
  private readonly headers: Record<string, string> = { 'Content-Type': 'application/json' };

  constructor(settings: ProviderSettings, apiKey?: string, options: ReviewRequestOptions = {}) {
    this.options = requestOptions(options);
    this.endpoint = chatEndpoint(settings.baseUrl);
    const parsed = capabilities.safeParse(settings);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
      throw new ProviderError(
        'configuration',
        `Missing or invalid openai-compatible settings: ${fields}.`,
      );
    }
    this.config = parsed.data;
    if (this.config.authMode === 'bearer') {
      if (!apiKey?.trim() || /[^!-~]/.test(apiKey)) {
        throw new ProviderError(
          'configuration',
          'OSS_PR_REVIEWER_API_KEY (Action api-key) is required for bearer authentication.',
        );
      }
      this.headers.Authorization = `Bearer ${apiKey}`;
    }
  }

  async review(input: ReviewInput) {
    const { model, tokenParameter, responseFormat, temperature } = this.config;
    const body = JSON.stringify({
      model,
      messages: chatMessages(input),
      [tokenParameter]: this.options.maxCompletionTokens,
      reasoning_effort: this.config.reasoningEffort,
      ...(temperature === '0' && { temperature: 0 }),
      ...(responseFormat === 'json-schema' && { response_format: gatewayFormat }),
      ...(responseFormat === 'json-object' && { response_format: { type: 'json_object' } }),
    });
    return executeChat(
      'openai-compatible',
      model,
      this.options,
      () => postJson(this.endpoint, this.headers, body, this.options.timeoutMs),
      (error) => normalizeFetchError('Gateway', error),
      parseCompletion,
      undefined,
      input.batchNumber,
    );
  }
}

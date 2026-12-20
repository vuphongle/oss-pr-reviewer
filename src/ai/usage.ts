import type { ProviderErrorCode } from './errors.js';

export interface ProviderUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}

export interface ProviderExecutionMetadata {
  provider: string;
  model: string;
  durationMs: number;
  attempts: number;
  usage?: ProviderUsage;
  errorCode?: ProviderErrorCode;
}

export function completionUsage(response: unknown): ProviderUsage | undefined {
  const data = (response as { usage?: Record<string, unknown> } | null)?.usage;
  if (!data) return;
  const usage: ProviderUsage = {};
  const add = (field: keyof ProviderUsage, count: unknown) => {
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
      usage[field] = count;
  };
  add('inputTokens', data.prompt_tokens);
  add('outputTokens', data.completion_tokens);
  add('totalTokens', data.total_tokens);
  add(
    'cachedInputTokens',
    (data.prompt_tokens_details as { cached_tokens?: unknown })?.cached_tokens,
  );
  add(
    'reasoningTokens',
    (data.completion_tokens_details as { reasoning_tokens?: unknown })?.reasoning_tokens,
  );
  return Object.keys(usage).length ? usage : undefined;
}

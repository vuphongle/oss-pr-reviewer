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
  batchNumber?: number;
  usage?: ProviderUsage;
  errorCode?: ProviderErrorCode;
}

export function completionUsage(response: unknown): ProviderUsage | undefined {
  const data = (response as { usage?: Record<string, unknown> } | null)?.usage;
  if (!data) return;
  return tokenCounts({
    inputTokens: data.prompt_tokens,
    outputTokens: data.completion_tokens,
    totalTokens: data.total_tokens,
    cachedInputTokens: (data.prompt_tokens_details as { cached_tokens?: unknown })?.cached_tokens,
    cacheWriteTokens: (data.prompt_tokens_details as { cache_write_tokens?: unknown })
      ?.cache_write_tokens,
    reasoningTokens: (data.completion_tokens_details as { reasoning_tokens?: unknown })
      ?.reasoning_tokens,
  });
}

export function tokenCounts(
  counters: Partial<Record<keyof ProviderUsage, unknown>>,
): ProviderUsage | undefined {
  const usage: ProviderUsage = {};
  for (const [field, count] of Object.entries(counters)) {
    if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
      usage[field as keyof ProviderUsage] = count;
  }
  return Object.keys(usage).length ? usage : undefined;
}

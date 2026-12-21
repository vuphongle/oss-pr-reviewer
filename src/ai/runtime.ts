import { retry } from '../shared/retry.js';
import type { ReviewResult } from '../types.js';
import { ProviderError } from './errors.js';
import { completionUsage, type ProviderExecutionMetadata, type ProviderUsage } from './usage.js';

export interface ReviewRequestOptions {
  maxRetries?: number;
  backoffMs?: (attempt: number, error: unknown) => number;
  timeoutMs?: number;
  maxCompletionTokens?: number;
  onExecution?: (metadata: ProviderExecutionMetadata) => void;
}

const MAX_RETRY_DELAY_MS = 60_000;

export function requestOptions(options: ReviewRequestOptions) {
  return {
    maxRetries: integerOption('max-retries', options.maxRetries ?? 2, 0, 10),
    timeoutMs: integerOption('timeout-ms', options.timeoutMs ?? 60_000, 1, 2147483647),
    maxCompletionTokens: integerOption(
      'max-completion-tokens',
      options.maxCompletionTokens ?? 4096,
      1,
    ),
    backoffMs: options.backoffMs ?? exponentialBackoff,
    onExecution: options.onExecution,
  };
}

export async function executeChat<T>(
  provider: string,
  model: string,
  options: ReturnType<typeof requestOptions>,
  request: () => Promise<T>,
  normalize: (error: unknown) => ProviderError,
  parse: (response: T) => ReviewResult,
  readUsage: (response: T) => ProviderUsage | undefined = completionUsage,
  batchNumber?: number,
) {
  const started = Date.now();
  const metadata: ProviderExecutionMetadata = { provider, model, attempts: 0, durationMs: 0 };
  if (batchNumber !== undefined) metadata.batchNumber = batchNumber;
  try {
    const response = await retry(
      options.maxRetries,
      options.backoffMs,
      () => {
        metadata.attempts++;
        return request();
      },
      (error) => {
        const { status, headers } = (error ?? {}) as {
          status?: number;
          headers?: globalThis.Headers;
        };
        if (headers?.get('x-should-retry') === 'false') return false;
        const code = normalize(error).code;
        if (!(
          status === 409 ||
          code === 'connection' ||
          code === 'timeout' ||
          code === 'rate_limit' ||
          code === 'service_unavailable'
        ))
          return false;
        if ((retryAfterMs(headers) ?? 0) > MAX_RETRY_DELAY_MS)
          throw new ProviderError(
            code,
            'Provider requested a retry delay longer than 60 seconds. Retry later.',
          );
        return true;
      },
    );
    metadata.usage = readUsage(response);
    return parse(response);
  } catch (error) {
    const failure = error instanceof ProviderError ? error : normalize(error);
    metadata.errorCode = failure.code;
    throw failure;
  } finally {
    metadata.durationMs = Date.now() - started;
    if (options.onExecution) void notifyExecution(options.onExecution, metadata);
  }
}

async function notifyExecution(
  observer: NonNullable<ReviewRequestOptions['onExecution']>,
  metadata: ProviderExecutionMetadata,
) {
  try {
    await observer(metadata);
  } catch {
    // Optional telemetry must never replace a review result or the original provider failure.
  }
}

function exponentialBackoff(attempt: number, error: unknown): number {
  const candidate = (error ?? {}) as { headers?: globalThis.Headers };
  return retryAfterMs(candidate.headers) ?? Math.min(1000 * 2 ** (attempt - 1), 8000);
}

function retryAfterMs(headers?: globalThis.Headers): number | undefined {
  const milliseconds = headers?.get('retry-after-ms');
  if (milliseconds?.trim()) {
    const delay = Number(milliseconds);
    if (Number.isFinite(delay) && delay >= 0) return delay;
  }
  const retryAfter = headers?.get('retry-after');
  if (!retryAfter?.trim()) return undefined;
  const seconds = Number(retryAfter);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
  return Number.isFinite(delay) ? Math.max(0, delay) : undefined;
}

function integerOption(
  name: string,
  value: number,
  minimum: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

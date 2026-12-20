export async function retry<T>(
  maxRetries: number,
  backoffMs: (attempt: number, error: unknown) => number,
  operation: () => Promise<T>,
  shouldRetry: (error: unknown) => boolean = isRetryable,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === maxRetries || !shouldRetry(error)) throw error;
      await sleep(backoffMs(attempt + 1, error));
    }
  }
  throw lastError;
}

export function isRetryable(error: unknown): boolean {
  const candidate = (error ?? {}) as { status?: number };
  return (
    candidate.status === 429 || (typeof candidate.status === 'number' && candidate.status >= 500)
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

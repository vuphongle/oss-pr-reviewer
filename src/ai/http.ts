import { httpError, ProviderError } from './errors.js';

export async function postJson(
  endpoint: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<unknown> {
  const response = await globalThis.fetch(endpoint, {
    method: 'POST',
    headers,
    body,
    redirect: 'manual',
    signal: globalThis.AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    if (response.ok) throw new ProviderError('invalid_response', 'Provider returned invalid JSON.');
  }
  if (!response.ok) {
    // Pass only retry hints and the error category to the retry policy.
    throw {
      status: response.status,
      headers: response.headers,
      code: data?.error?.code ?? data?.error?.type,
    };
  }
  return data;
}

export function normalizeFetchError(label: string, error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
    return new ProviderError('timeout', `${label} request timed out.`);
  if (error instanceof TypeError)
    return new ProviderError('connection', `${label} connection failed.`);
  const failure = (error ?? {}) as { status?: number; code?: unknown };
  return httpError(label, failure.status, failure.code);
}

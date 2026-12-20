export type ProviderErrorCode =
  | 'configuration'
  | 'authentication'
  | 'permission'
  | 'rate_limit'
  | 'quota'
  | 'timeout'
  | 'connection'
  | 'service_unavailable'
  | 'unsupported_parameter'
  | 'context_exceeded'
  | 'output_truncated'
  | 'refused'
  | 'invalid_response'
  | 'request_failed';

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function httpError(label: string, status?: number, code?: unknown): ProviderError {
  if (status === 401)
    return new ProviderError(
      'authentication',
      `${label} authentication failed. Check the selected API key.`,
    );
  if (status === 403)
    return new ProviderError('permission', `${label} denied access to the requested resource.`);
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached')
    return new ProviderError(
      'quota',
      `${label} quota exhausted. Check billing and account limits.`,
    );
  if (status === 429)
    return new ProviderError('rate_limit', `${label} rate limit reached. Retry later.`);
  if (status === 408) return new ProviderError('timeout', `${label} review request timed out.`);
  if (status === 413 || code === 'context_length_exceeded')
    return new ProviderError(
      'context_exceeded',
      `${label} context exceeded. Reduce the batch size.`,
    );
  if (status === 404)
    return new ProviderError('configuration', `${label} endpoint or model not found.`);
  if (status === 400 || status === 422)
    return new ProviderError(
      'unsupported_parameter',
      `${label} rejected the request. Check model and request parameters.`,
    );
  if (status && status >= 500)
    return new ProviderError(
      'service_unavailable',
      `${label} service is temporarily unavailable. Retry later.`,
    );
  return new ProviderError(
    'request_failed',
    `${label} review request failed${status ? ' (HTTP ' + status + ')' : ''}.`,
  );
}

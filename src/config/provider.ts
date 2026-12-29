import process from 'node:process';

export interface ProviderSettings {
  providerName?: string;
  model?: string;
  baseUrl?: string;
  authMode?: string;
  responseFormat?: string;
  tokenParameter?: string;
  reasoningEffort?: string;
  temperature?: string;
  maxCompletionTokens?: string;
  timeoutMs?: string;
  maxRetries?: string;
  metrics?: boolean;
}

export function hasGatewayOptions(settings: ProviderSettings) {
  return Boolean(
    settings.baseUrl ||
    settings.authMode ||
    settings.tokenParameter ||
    settings.temperature ||
    settings.reasoningEffort !== undefined,
  );
}

export function resolveProviderSettings(
  options: ProviderSettings,
  env = process.env,
): ProviderSettings {
  // Switching adapters explicitly must not carry over another adapter's settings.
  if (
    options.providerName &&
    env.OSS_PR_REVIEWER_PROVIDER &&
    options.providerName !== env.OSS_PR_REVIEWER_PROVIDER
  ) {
    return options;
  }
  return {
    maxCompletionTokens: options.maxCompletionTokens ?? env.OSS_PR_REVIEWER_MAX_COMPLETION_TOKENS,
    timeoutMs: options.timeoutMs ?? env.OSS_PR_REVIEWER_TIMEOUT_MS,
    maxRetries: options.maxRetries ?? env.OSS_PR_REVIEWER_MAX_RETRIES,
    metrics: options.metrics,
    providerName: options.providerName ?? env.OSS_PR_REVIEWER_PROVIDER,
    model: options.model ?? env.OSS_PR_REVIEWER_MODEL,
    baseUrl: options.baseUrl ?? env.OSS_PR_REVIEWER_BASE_URL,
    authMode: options.authMode ?? env.OSS_PR_REVIEWER_AUTH_MODE,
    responseFormat: options.responseFormat ?? env.OSS_PR_REVIEWER_RESPONSE_FORMAT,
    tokenParameter: options.tokenParameter ?? env.OSS_PR_REVIEWER_TOKEN_PARAMETER,
    reasoningEffort: options.reasoningEffort ?? env.OSS_PR_REVIEWER_REASONING_EFFORT,
    temperature: options.temperature ?? env.OSS_PR_REVIEWER_TEMPERATURE,
  };
}

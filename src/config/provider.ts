import process from 'node:process';

export interface ProviderSettings {
  providerName?: string;
  model?: string;
  baseUrl?: string;
  authMode?: string;
  responseFormat?: string;
  tokenParameter?: string;
  temperature?: string;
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
    providerName: options.providerName ?? env.OSS_PR_REVIEWER_PROVIDER,
    model: options.model ?? env.OSS_PR_REVIEWER_MODEL,
    baseUrl: options.baseUrl ?? env.OSS_PR_REVIEWER_BASE_URL,
    authMode: options.authMode ?? env.OSS_PR_REVIEWER_AUTH_MODE,
    responseFormat: options.responseFormat ?? env.OSS_PR_REVIEWER_RESPONSE_FORMAT,
    tokenParameter: options.tokenParameter ?? env.OSS_PR_REVIEWER_TOKEN_PARAMETER,
    temperature: options.temperature ?? env.OSS_PR_REVIEWER_TEMPERATURE,
  };
}

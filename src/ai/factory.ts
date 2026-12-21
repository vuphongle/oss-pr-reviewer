import process from 'node:process';
import type { ReviewRequestOptions } from './runtime.js';
import type { AppConfig } from '../config/index.js';
import { ProviderError } from './errors.js';
import type { ProviderSettings } from '../config/provider.js';
import { AnthropicReviewProvider } from './anthropic.js';
import { OpenAiCompatibleReviewProvider } from './openai-compatible.js';
import { OpenAiReviewProvider } from './client.js';
import type { ReviewProvider } from './provider.js';

export const DEFAULT_PROVIDER = 'openai';

interface Adapter {
  key: keyof Omit<AppConfig, 'githubToken'>;
  build: (
    settings: ProviderSettings,
    key: string | undefined,
    options: ReviewRequestOptions,
  ) => ReviewProvider;
}

const adapters = new Map<string, Adapter>([
  [
    'anthropic',
    {
      key: 'anthropicApiKey',
      build: (settings, key, options) => new AnthropicReviewProvider(settings, key, options),
    },
  ],
  [
    'openai-compatible',
    {
      key: 'apiKey',
      build: (settings, key, options) => new OpenAiCompatibleReviewProvider(settings, key, options),
    },
  ],
  [
    DEFAULT_PROVIDER,
    {
      key: 'openaiApiKey',
      build: (settings, key, options) => {
        if (
          settings.baseUrl ||
          settings.authMode ||
          settings.responseFormat ||
          settings.tokenParameter ||
          settings.temperature
        ) {
          throw new ProviderError(
            'configuration',
            'Gateway options require provider openai-compatible.',
          );
        }
        if (!key?.trim()) {
          throw new ProviderError(
            'configuration',
            'OPENAI_API_KEY is required for OpenAI. Set it in the environment, .env or the openai-api-key Action input.',
          );
        }
        if (settings.model !== undefined && !settings.model.trim()) {
          throw new ProviderError('configuration', 'Model ID must not be blank.');
        }
        return new OpenAiReviewProvider(key, settings.model, undefined, options);
      },
    },
  ],
]);

function getAdapter(name = DEFAULT_PROVIDER) {
  const adapter = adapters.get(name);
  if (!adapter)
    throw new ProviderError(
      'configuration',
      `Unsupported provider. Choose one of ${[...adapters.keys()].join(', ')}.`,
    );
  return adapter;
}

export function providerCredential(name: string | undefined, credentials: AppConfig) {
  return credentials[getAdapter(name).key];
}

export function createReviewProvider(
  settings: ProviderSettings,
  credentials: AppConfig,
): ReviewProvider {
  const adapter = getAdapter(settings.providerName);
  const options: ReviewRequestOptions = {
    maxCompletionTokens: decimal('max-completion-tokens', settings.maxCompletionTokens),
    timeoutMs: decimal('timeout-ms', settings.timeoutMs),
    maxRetries: decimal('max-retries', settings.maxRetries),
  };
  if (settings.metrics) {
    options.onExecution = (metadata) => {
      const model = Object.values(credentials).some(
        (secret) => secret && metadata.model.includes(secret),
      )
        ? '[REDACTED]'
        : metadata.model;
      process.stderr.write(JSON.stringify({ ...metadata, model }) + '\n');
    };
  }
  return adapter.build(settings, credentials[adapter.key], options);
}

function decimal(name: string, value?: string) {
  if (value === undefined) return;
  if (!/^\d+$/.test(value))
    throw new ProviderError('configuration', `${name} must be a decimal integer.`);
  return Number(value);
}

import type { AppConfig } from '../config/index.js';
import { ProviderError } from './errors.js';
import type { ProviderSettings } from '../config/provider.js';
import { OpenAiCompatibleReviewProvider } from './openai-compatible.js';
import { OpenAiReviewProvider } from './client.js';
import type { ReviewProvider } from './provider.js';

export const DEFAULT_PROVIDER = 'openai';

type Builder = (settings: ProviderSettings, credentials: AppConfig) => ReviewProvider;

const builders = new Map<string, Builder>([
  [
    'openai-compatible',
    (settings, credentials) => new OpenAiCompatibleReviewProvider(settings, credentials.apiKey),
  ],
  [
    DEFAULT_PROVIDER,
    (settings, credentials) => {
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
      if (!credentials.openaiApiKey?.trim()) {
        throw new ProviderError(
          'configuration',
          'OPENAI_API_KEY is required for OpenAI. Set it in the environment, .env or the openai-api-key Action input.',
        );
      }
      if (settings.model !== undefined && !settings.model.trim()) {
        throw new ProviderError('configuration', 'Model ID must not be blank.');
      }
      return new OpenAiReviewProvider(credentials.openaiApiKey, settings.model);
    },
  ],
]);

export const createReviewProvider: Builder = (settings, credentials) => {
  const build = builders.get(settings.providerName ?? DEFAULT_PROVIDER);
  if (!build)
    throw new ProviderError(
      'configuration',
      `Unsupported provider. Choose one of ${[...builders.keys()].join(', ')}.`,
    );
  return build(settings, credentials);
};

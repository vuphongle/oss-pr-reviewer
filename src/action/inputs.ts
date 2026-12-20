import { createReviewProvider } from '../ai/factory.js';
import type { ProviderSettings } from '../config/provider.js';
import type { Severity } from '../types.js';
import type { ReviewCommandOptions } from '../cli/commands/review.js';
import type { PullRequestEvent } from './event.js';

const severities: Severity[] = ['low', 'medium', 'high', 'critical'];

export interface ActionInputs extends ProviderSettings {
  githubToken: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
  apiKey?: string;
  minSeverity?: Severity;
  sinceHead?: string;
  postComment: boolean;
}

export interface ActionEnvironment {
  GITHUB_TOKEN?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  ACTION_PROVIDER?: string;
  ACTION_API_KEY?: string;
  ACTION_BASE_URL?: string;
  ACTION_AUTH_MODE?: string;
  ACTION_RESPONSE_FORMAT?: string;
  ACTION_TOKEN_PARAMETER?: string;
  ACTION_TEMPERATURE?: string;
  ACTION_MODEL?: string;
  ACTION_REVIEW_SCOPE?: string;
  ACTION_SINCE_HEAD?: string;
  ACTION_MIN_SEVERITY?: string;
  ACTION_POST_COMMENT?: string;
}

export function actionCredentials(environment: ActionEnvironment) {
  return {
    openaiApiKey: environment.OPENAI_API_KEY?.trim() || undefined,
    anthropicApiKey: environment.ANTHROPIC_API_KEY?.trim() || undefined,
    apiKey: environment.ACTION_API_KEY?.trim() || undefined,
  };
}

export function parseActionInputs(environment: ActionEnvironment): ActionInputs {
  const githubToken = environment.GITHUB_TOKEN?.trim();
  if (!githubToken) throw new Error('GITHUB_TOKEN is required for the GitHub Action.');

  const model = environment.ACTION_MODEL?.trim() || undefined;
  const rawSeverity = environment.ACTION_MIN_SEVERITY?.trim() || undefined;
  if (rawSeverity && !severities.includes(rawSeverity as Severity)) {
    throw new Error(
      `Unsupported Action severity '${rawSeverity}'. Choose low, medium, high, or critical.`,
    );
  }
  const rawPostComment = environment.ACTION_POST_COMMENT?.trim() || 'false';
  if (rawPostComment !== 'true' && rawPostComment !== 'false') {
    throw new Error("Invalid post-comment value. Use 'true' or 'false'.");
  }

  const scope = environment.ACTION_REVIEW_SCOPE?.trim() ?? 'full';
  const sinceHead = environment.ACTION_SINCE_HEAD?.trim() || undefined;
  if (scope !== 'full' && scope !== 'incremental') {
    throw new Error("Invalid review-scope. Use 'full' or 'incremental'.");
  }
  if (scope === 'incremental') {
    if (!sinceHead || !/^[a-f0-9]{40}$/i.test(sinceHead)) {
      throw new Error('Incremental review requires a 40-character hexadecimal since-head SHA.');
    }
    if (rawPostComment === 'true') {
      throw new Error('Incremental review is summary-only. Disable post-comment.');
    }
  } else if (sinceHead) {
    throw new Error('since-head requires review-scope set to incremental.');
  }

  return {
    githubToken,
    sinceHead,
    ...actionCredentials(environment),
    providerName: environment.ACTION_PROVIDER?.trim() || undefined,
    baseUrl: environment.ACTION_BASE_URL?.trim() || undefined,
    authMode: environment.ACTION_AUTH_MODE?.trim() || undefined,
    responseFormat: environment.ACTION_RESPONSE_FORMAT?.trim() || undefined,
    tokenParameter: environment.ACTION_TOKEN_PARAMETER?.trim() || undefined,
    temperature: environment.ACTION_TEMPERATURE?.trim() || undefined,
    model,
    minSeverity: rawSeverity as Severity | undefined,
    postComment: rawPostComment === 'true',
  };
}

export function buildActionReviewOptions(
  event: PullRequestEvent,
  inputs: ActionInputs,
): ReviewCommandOptions {
  const {
    apiKey,
    openaiApiKey,
    anthropicApiKey,
    providerName,
    model,
    baseUrl,
    authMode,
    responseFormat,
    tokenParameter,
    temperature,
  } = inputs;
  return {
    url: event.url,
    ...(inputs.sinceHead && { sinceHead: inputs.sinceHead, expectedHeadSha: event.headSha }),
    provider: createReviewProvider(
      { providerName, model, baseUrl, authMode, responseFormat, tokenParameter, temperature },
      { apiKey, openaiApiKey, anthropicApiKey },
    ),
    minSeverity: inputs.minSeverity,
  };
}

export function redactSecrets(value: string, secrets: string[]): string {
  return secrets
    .filter(Boolean)
    .reduce((redacted, secret) => redacted.split(secret).join('[REDACTED]'), value);
}

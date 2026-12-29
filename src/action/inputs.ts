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
  batchContext?: boolean;
  allowPartial?: boolean;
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
  ACTION_REASONING_EFFORT?: string;
  ACTION_TEMPERATURE?: string;
  ACTION_MAX_COMPLETION_TOKENS?: string;
  ACTION_TIMEOUT_MS?: string;
  ACTION_MAX_RETRIES?: string;
  ACTION_METRICS?: string;
  ACTION_BATCH_CONTEXT?: string;
  ACTION_ALLOW_PARTIAL?: string;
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

function flag(name: string, raw?: string) {
  const value = raw?.trim();
  if (!value) return;
  if (value !== 'true' && value !== 'false')
    throw new Error(`Invalid ${name} value. Use 'true' or 'false'.`);
  return value === 'true';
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
  const postComment = flag('post-comment', environment.ACTION_POST_COMMENT) ?? false;
  const allowPartial = flag('allow-partial', environment.ACTION_ALLOW_PARTIAL);
  if (postComment && allowPartial)
    throw new Error('Partial results are summary-only. Disable post-comment.');

  const scope = environment.ACTION_REVIEW_SCOPE?.trim() ?? 'full';
  const sinceHead = environment.ACTION_SINCE_HEAD?.trim() || undefined;
  if (scope !== 'full' && scope !== 'incremental') {
    throw new Error("Invalid review-scope. Use 'full' or 'incremental'.");
  }
  if (scope === 'incremental') {
    if (!sinceHead || !/^[a-f0-9]{40}$/i.test(sinceHead)) {
      throw new Error('Incremental review requires a 40-character hexadecimal since-head SHA.');
    }
    if (postComment) {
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
    reasoningEffort: environment.ACTION_REASONING_EFFORT?.trim() || undefined,
    temperature: environment.ACTION_TEMPERATURE?.trim() || undefined,
    model,
    minSeverity: rawSeverity as Severity | undefined,
    postComment,
    allowPartial,
    batchContext: flag('batch-context', environment.ACTION_BATCH_CONTEXT),
    metrics: flag('metrics', environment.ACTION_METRICS),
    maxCompletionTokens: environment.ACTION_MAX_COMPLETION_TOKENS?.trim() || undefined,
    timeoutMs: environment.ACTION_TIMEOUT_MS?.trim() || undefined,
    maxRetries: environment.ACTION_MAX_RETRIES?.trim() || undefined,
  };
}

export function buildActionReviewOptions(
  event: PullRequestEvent,
  inputs: ActionInputs,
): ReviewCommandOptions {
  const {
    sinceHead,
    allowPartial,
    batchContext,
    minSeverity,
    githubToken,
    apiKey,
    openaiApiKey,
    anthropicApiKey,
    ...settings
  } = inputs;
  return {
    url: event.url,
    ...(sinceHead && { sinceHead, expectedHeadSha: event.headSha }),
    allowPartial,
    batchContext,
    minSeverity,
    provider: createReviewProvider(settings, {
      githubToken,
      apiKey,
      openaiApiKey,
      anthropicApiKey,
    }),
  };
}

export function redactSecrets(value: string, secrets: string[]): string {
  return secrets
    .filter(Boolean)
    .reduce((redacted, secret) => redacted.split(secret).join('[REDACTED]'), value);
}

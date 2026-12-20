import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicReviewProvider } from '../src/ai/anthropic.js';
import { createReviewProvider } from '../src/ai/factory.js';
import { assertActionCredentialsAvailable } from '../src/action/security.js';
import { REVIEW_SYSTEM_PROMPT } from '../src/review/prompt.js';
import { findingSchema, reviewResultSchema } from '../src/review/schema.js';
import { pullRequestFixture, resultFixture } from './fixtures.js';

const settings = { providerName: 'anthropic', model: 'custom-model' };
const credentials = {
  anthropicApiKey: 'native-only',
  openaiApiKey: 'openai-only',
  apiKey: 'gateway-only',
  githubToken: 'github-only',
};
const input = {
  pullRequest: pullRequestFixture,
  batch: { files: pullRequestFixture.files.slice(0, 1), characterCount: 100 },
  reviewRules: [{ id: 'rule-one', description: 'Check boundaries' }],
};
const block = { type: 'text', text: JSON.stringify(resultFixture()) };
const message = { type: 'message', stop_reason: 'end_turn', content: [block] };
const reply = (value: unknown, status = 200) => globalThis.Response.json(value, { status });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Anthropic Messages', () => {
  it('uses a fixed destination, isolated credentials and a schema matching the review contract', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://wrong.example');
    const fetch = vi
      .fn()
      .mockResolvedValue(
        reply({ ...message, content: [{ type: 'thinking', thinking: 'hidden' }, block] }),
      );
    vi.stubGlobal('fetch', fetch);
    await expect(createReviewProvider(settings, credentials).review(input)).resolves.toEqual(
      resultFixture(),
    );
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.redirect).toBe('manual');
    expect(init.headers).toEqual({
      'content-type': 'application/json',
      'anthropic-version': '2026-10-21',
      'x-api-key': 'native-only',
    });
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      model: settings.model,
      system: REVIEW_SYSTEM_PROMPT,
      max_tokens: 4096,
      messages: [{ role: 'user', content: expect.stringContaining('Check boundaries') }],
      output_config: { format: { type: 'json_schema', schema: expect.any(Object) } },
    });
    expect(body.messages[0].content).toContain('src/api/account.ts');
    expect(init.body).not.toMatch(/src\/removed|github-only|gateway-only|openai-only|native-only/);
    const schema = body.output_config.format.schema;
    expect(schema.required).toEqual(Object.keys(reviewResultSchema.shape));
    expect(schema.properties.findings.items.required).toEqual(Object.keys(findingSchema.shape));
    expect(schema.properties.findings.items.additionalProperties).toBe(false);
  });
  it('requires an explicit model and the selected secret, including on forks', () => {
    expect(() =>
      createReviewProvider(settings, { ...credentials, anthropicApiKey: undefined }),
    ).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => createReviewProvider({ ...settings, model: '  ' }, credentials)).toThrow(/model/);
    const env = { ACTION_PROVIDER: 'anthropic', OPENAI_API_KEY: 'other', ACTION_API_KEY: 'other' };
    expect(() => assertActionCredentialsAvailable({ isFork: true }, env)).toThrow(/fork/);
    expect(() =>
      assertActionCredentialsAvailable({ isFork: true }, { ...env, ANTHROPIC_API_KEY: 'test' }),
    ).not.toThrow();
  });
  it.each([
    { authMode: 'none' },
    { baseUrl: 'https://other.test' },
    { responseFormat: 'json-object' },
    { temperature: '0' },
    { tokenParameter: 'max_tokens' },
  ])('rejects conflicting options %j', (options) => {
    expect(() => createReviewProvider({ ...settings, ...options }, credentials)).toThrow(
      /Gateway options|response-format/,
    );
  });
  it('retries overload on the same endpoint and records only reported counters', async () => {
    const onExecution = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(reply({ error: { type: 'overloaded_error' } }, 529))
      .mockResolvedValueOnce(
        reply({
          ...message,
          usage: {
            input_tokens: 7,
            output_tokens: 4,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 0,
          },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const provider = new AnthropicReviewProvider(
      { ...settings, responseFormat: 'prompt' },
      'test',
      { maxCompletionTokens: 512, backoffMs: () => 0, onExecution },
    );
    await provider.review(input);
    expect(fetch).toHaveBeenCalledTimes(2);
    const [[url, init], [next, second]] = fetch.mock.calls;
    expect(next).toBe(url);
    expect(second.body).toBe(init.body);
    expect(JSON.parse(init.body)).not.toHaveProperty('output_config');
    expect(JSON.parse(init.body).max_tokens).toBe(512);
    expect(onExecution).toHaveBeenCalledExactlyOnceWith({
      provider: 'anthropic',
      model: settings.model,
      durationMs: expect.any(Number),
      attempts: 2,
      usage: { inputTokens: 7, outputTokens: 4, cacheWriteTokens: 10, cachedInputTokens: 0 },
    });
  });
  it.each([
    [{ stop_reason: 'refusal' }, 'refused'],
    [{ stop_reason: 'max_tokens' }, 'output_truncated'],
    [{ stop_reason: 'model_context_window_exceeded' }, 'context_exceeded'],
    [{ stop_reason: 'tool_use' }, 'invalid_response'],
    [{ stop_reason: null }, 'invalid_response'],
    [{ content: [] }, 'invalid_response'],
    [{ content: [block, block] }, 'invalid_response'],
    [{ content: [{ type: 'tool_use' }, block] }, 'invalid_response'],
    [{ content: [{ type: 'text', text: 'invalid' }] }, 'invalid_response'],
    [{ content: [{ type: 'text', text: '{}' }] }, 'invalid_response'],
  ])('rejects unusable messages without retry or fallback (case %#)', async (overrides, code) => {
    const fetch = vi.fn().mockResolvedValue(reply({ ...message, ...overrides }));
    vi.stubGlobal('fetch', fetch);
    await expect(createReviewProvider(settings, credentials).review(input)).rejects.toMatchObject({
      code,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
  it.each([
    [402, 'billing_error', 'quota'],
    [500, 'timeout_error', 'timeout'],
    [504, 'timeout_error', 'timeout'],
  ] as const)('classifies HTTP %i and respects retry suppression', async (status, type, code) => {
    const response = reply({ error: { type } }, status);
    if (status >= 500) response.headers.set('x-should-retry', 'false');
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);
    await expect(createReviewProvider(settings, credentials).review(input)).rejects.toMatchObject({
      code,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
  it.each([401, 400, 307])(
    'suppresses upstream data and does not switch protocols for HTTP %s',
    async (status) => {
      const fetch = vi
        .fn()
        .mockResolvedValue(reply({ error: { message: 'sensitive data' } }, status));
      vi.stubGlobal('fetch', fetch);
      await expect(createReviewProvider(settings, credentials).review(input)).rejects.toMatchObject(
        { message: expect.not.stringContaining('sensitive') },
      );
      expect(fetch).toHaveBeenCalledOnce();
    },
  );
});

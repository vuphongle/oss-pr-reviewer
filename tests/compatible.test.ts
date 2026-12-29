import { OpenAiCompatibleReviewProvider } from '../src/ai/openai-compatible.js';
import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createReviewProvider } from '../src/ai/factory.js';
import { reviewInputFixture as input, resultFixture } from './fixtures.js';

const settings = {
  providerName: 'openai-compatible',
  model: 'vendor/model:custom',
  baseUrl: 'https://example.test/proxy/v1/',
};
const credentials = {
  apiKey: 'gateway-only',
  openaiApiKey: 'secret',
  githubToken: 'github-secret',
};
const choice = { finish_reason: 'stop', message: { content: JSON.stringify(resultFixture()) } };
const success = () => globalThis.Response.json({ choices: [choice] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('compatible Chat Completions', () => {
  it('honors zero retries on temporary errors and validates strict-mode responses locally', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(globalThis.Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(
        globalThis.Response.json({
          choices: [{ finish_reason: 'stop', message: { content: '{"findings":[]}' } }],
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const provider = createReviewProvider(
      { ...settings, responseFormat: 'json-schema', maxRetries: '0' },
      credentials,
    );
    await expect(provider.review(input)).rejects.toMatchObject({ code: 'service_unavailable' });
    await expect(provider.review(input)).rejects.toMatchObject({ code: 'invalid_response' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('keeps gateway keys isolated and preserves opaque model and path prefix', async () => {
    vi.stubEnv('OPENAI_CUSTOM_HEADERS', 'X-Secret: secret');
    const fetch = vi.fn().mockResolvedValue(success());
    vi.stubGlobal('fetch', fetch);
    await expect(createReviewProvider(settings, credentials).review(input)).resolves.toEqual(
      resultFixture(),
    );
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://example.test/proxy/v1/chat/completions');
    expect(init.redirect).toBe('manual');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer gateway-only',
    });
    expect(JSON.parse(init.body)).toEqual({
      model: settings.model,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: expect.stringContaining('untrusted') },
        { role: 'user', content: expect.stringContaining('src/api/account.ts') },
      ],
    });
  });

  it('supports a local no-auth prompt-only endpoint and configurable request fields', async () => {
    const fetch = vi.fn().mockResolvedValue(success());
    vi.stubGlobal('fetch', fetch);
    const provider = createReviewProvider(
      {
        ...settings,
        baseUrl: 'http://localhost:11434/v1',
        authMode: 'none',
        responseFormat: 'prompt',
        tokenParameter: 'max_completion_tokens',
        reasoningEffort: 'none',
        temperature: '0',
      },
      credentials,
    );
    await provider.review(input);
    const [, init] = fetch.mock.calls[0];
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(init.body)).toEqual({
      model: settings.model,
      messages: expect.any(Array),
      temperature: 0,
      reasoning_effort: 'none',
      max_completion_tokens: 4096,
    });
  });

  it.each([
    '',
    'http://remote.test',
    'https://u:p@example.test',
    'https://example.test/?key=secret',
    'https://example.test/#secret',
    'file:///tmp/test',
    'http://localhost.example.test',
  ])('rejects unsafe or missing API root %s', (baseUrl) => {
    expect(() => createReviewProvider({ ...settings, baseUrl }, credentials)).toThrow(/base-url/);
  });
  it('rejects unknown reasoning levels and incompatible provider settings', () => {
    expect(() =>
      createReviewProvider({ ...settings, reasoningEffort: 'off' }, credentials),
    ).toThrow(/reasoningEffort/);
    expect(() => createReviewProvider({ reasoningEffort: 'low' }, credentials)).toThrow(
      /openai-compatible/,
    );
  });
  it('rejects missing models, wrong auth mode and credential fallback', () => {
    expect(() => createReviewProvider({ ...settings, model: ' ' }, credentials)).toThrow(/model/);
    expect(() => createReviewProvider({ ...settings, authMode: 'auto' }, credentials)).toThrow(
      /authMode/,
    );
    expect(() => createReviewProvider(settings, { openaiApiKey: 'secret' })).toThrow(
      /OSS_PR_REVIEWER_API_KEY/,
    );
    expect(() => createReviewProvider({ baseUrl: settings.baseUrl }, credentials)).toThrow(
      /openai-compatible/,
    );
  });
  it.each([
    [{ ...choice, finish_reason: 'length' }, 'output_truncated'],
    [{ ...choice, finish_reason: 'content_filter' }, 'refused'],
    [{ ...choice, message: { refusal: 'blocked' } }, 'refused'],
    [{ ...choice, finish_reason: 'tool_calls' }, 'invalid_response'],
    [{ message: choice.message }, 'invalid_response'],
    [{ ...choice, message: { content: ' ' } }, 'invalid_response'],
    [{ ...choice, message: { content: 'not json' } }, 'invalid_response'],
    [{ ...choice, message: { content: '{}' } }, 'invalid_response'],
  ])('fails closed for %j', async (bad, code) => {
    const fetch = vi.fn().mockResolvedValue(globalThis.Response.json({ choices: [bad] }));
    vi.stubGlobal('fetch', fetch);
    await expect(createReviewProvider(settings, credentials).review(input)).rejects.toMatchObject({
      code,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe('compatible request policy', () => {
  it.each([
    [401, undefined, 'authentication'],
    [403, undefined, 'permission'],
    [404, undefined, 'configuration'],
    [400, 'context_length_exceeded', 'context_exceeded'],
    [422, undefined, 'unsupported_parameter'],
    [429, 'insufficient_quota', 'quota'],
    [307, undefined, 'request_failed'],
  ])(
    'never retries permanent HTTP %s errors or exposes upstream data',
    async (status, code, expected) => {
      const fetch = vi
        .fn()
        .mockResolvedValue(
          globalThis.Response.json(
            { error: { message: 'secret', code } },
            { status, headers: { 'x-should-retry': 'true' } },
          ),
        );
      vi.stubGlobal('fetch', fetch);
      const result = createReviewProvider(settings, credentials).review(input);
      await expect(result).rejects.toMatchObject({
        code: expected,
        message: expect.not.stringContaining('secret'),
      });
      expect(fetch).toHaveBeenCalledOnce();
    },
  );
  it('reports only supplied token counters and tracks attempts for the original endpoint', async () => {
    const onExecution = vi.fn();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new globalThis.Response('', { status: 429, headers: { 'Retry-After': '0' } }),
      )
      .mockResolvedValueOnce(
        globalThis.Response.json({
          choices: [choice],
          usage: { prompt_tokens: 24, completion_tokens_details: { reasoning_tokens: 3 } },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const provider = new OpenAiCompatibleReviewProvider(settings, 'test', { onExecution });
    await provider.review(input);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][0]).toBe(fetch.mock.calls[1][0]);
    expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
    expect(onExecution).toHaveBeenCalledExactlyOnceWith({
      provider: settings.providerName,
      model: settings.model,
      attempts: 2,
      durationMs: expect.any(Number),
      usage: { inputTokens: 24, reasoningTokens: 3 },
    });
  });
  it('bounds repeated failures and omits missing usage', async () => {
    const onExecution = vi.fn();
    const fetch = vi
      .fn()
      .mockImplementation(async () => new globalThis.Response('unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const provider = new OpenAiCompatibleReviewProvider(settings, 'test', {
      onExecution,
      backoffMs: () => 0,
    });
    await expect(provider.review(input)).rejects.toMatchObject({ code: 'service_unavailable' });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(onExecution).toHaveBeenCalledWith(
      expect.objectContaining({ attempts: 3, errorCode: 'service_unavailable' }),
    );
    expect(onExecution.mock.calls[0][0].usage).toBeUndefined();
  });
  it('isolates sync and async telemetry failures from provider errors and results', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new globalThis.Response('', { status: 401 }))
      .mockResolvedValueOnce(success());
    vi.stubGlobal('fetch', fetch);
    const onExecution = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('observer failed');
      })
      .mockRejectedValueOnce(new Error('async observer failed'));
    const provider = new OpenAiCompatibleReviewProvider(settings, 'test', { onExecution });
    await expect(provider.review(input)).rejects.toMatchObject({ code: 'authentication' });
    await expect(provider.review(input)).resolves.toEqual(resultFixture());
    expect(onExecution).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps invalid upstream responses out of errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new globalThis.Response('not-json-secret')));
    await expect(createReviewProvider(settings, credentials).review(input)).rejects.toMatchObject({
      code: 'invalid_response',
      message: expect.not.stringContaining('secret'),
    });
  });
});

it('applies the timeout through response body consumption and never follows a redirect', async () => {
  const paths: string[] = [];
  const server = createServer((req, res) => {
    paths.push(req.url!);
    if (req.url?.startsWith('/redirect/')) {
      res.writeHead(307, { Location: '/other' });
      res.end();
    } else {
      res.writeHead(200);
      res.write('{');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No port');
    const endpoint = (path: string) =>
      new OpenAiCompatibleReviewProvider(
        { ...settings, baseUrl: `http://127.0.0.1:${address.port}/${path}` },
        'gateway-only',
        { timeoutMs: 250, maxRetries: 0 },
      );
    await expect(endpoint('redirect').review(input)).rejects.toMatchObject({
      code: 'request_failed',
    });
    await expect(endpoint('slow').review(input)).rejects.toMatchObject({ code: 'timeout' });
    expect(paths).toEqual(['/redirect/chat/completions', '/slow/chat/completions']);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

import { describe, expect, it, vi } from 'vitest';
import { parseActionInputs } from '../src/action/inputs.js';
import { boundSummary } from '../src/action/summary.js';
import { ProviderError } from '../src/ai/errors.js';
import { createReviewProvider } from '../src/ai/factory.js';
import type { ReviewProvider } from '../src/ai/provider.js';
import { resolveProviderSettings } from '../src/config/provider.js';
import { DEFAULT_REPOSITORY_CONFIG } from '../src/config/repository.js';
import { renderMarkdown } from '../src/report/markdown.js';
import { renderJson } from '../src/report/json.js';
import { DEFAULT_REVIEW_BUDGET } from '../src/review/batching.js';
import { buildReviewPrompt, REVIEW_SYSTEM_PROMPT } from '../src/review/prompt.js';
import { reviewPullRequest } from '../src/review/reviewer.js';
import {
  findingFixture,
  pullRequestFixture,
  reviewInputFixture,
  resultFixture,
} from './fixtures.js';

const files = Array.from({ length: 6 }, (_, i) => ({
  ...reviewInputFixture.batch.files[0],
  path: i + '.ts',
}));
const pr = { ...pullRequestFixture, files, changedFileCount: files.length };
const config = { ...DEFAULT_REPOSITORY_CONFIG, context: { maxFilesPerBatch: 1 } };
const run = (provider: ReviewProvider) =>
  reviewPullRequest(pr, provider, 'low', config, 20, undefined, { allowPartial: true });

describe('partial review', () => {
  it('drains remaining work, validates against the right batch and records only successful coverage', async () => {
    const data = {
      pullRequest: pr,
      ...(await run({
        async review({ batchNumber, batch }) {
          if (batchNumber === 1 || batchNumber === 4)
            throw new ProviderError('timeout', 'private diagnostic');
          return resultFixture({
            summary: String(batchNumber),
            findings: [findingFixture({ file: batch.files[0].path, line: null })],
          });
        },
      })),
    };
    expect(data.reviewedFileCount).toBe(4);
    expect(data.batchCount).toBe(6);
    expect(data.result.findings.map((f) => f.file)).toEqual(['1.ts', '2.ts', '4.ts', '5.ts']);
    expect(data.result.summary).toMatch(/Incomplete review.*2 of 6.*\n\n2 3 5 6/);
    expect(data.skippedFiles).toEqual([
      { path: '0.ts', reason: 'batch 1 failed (timeout)' },
      { path: '3.ts', reason: 'batch 4 failed (timeout)' },
    ]);
    expect(boundSummary(renderMarkdown(data), 512)).toContain('Incomplete review');
    const json = renderJson(data);
    expect(json).not.toContain('private diagnostic');
    expect(JSON.parse(json)).not.toHaveProperty('failedBatchCount');
    expect(JSON.parse(json).result.summary).toContain('Incomplete review');
  });
  it('avoids a clean verdict after a batch failure', async () => {
    const result = await run({
      async review({ batchNumber }) {
        if (batchNumber === 2) throw new ProviderError('invalid_response', 'bad');
        return resultFixture({ findings: [] });
      },
    });
    expect(result.result.riskLevel).toBe('unknown');
    expect(renderMarkdown({ pullRequest: pr, ...result })).toContain(
      'Failed batches still need review',
    );
  });
  it.each([
    'authentication',
    'configuration',
    'quota',
    'permission',
    'refused',
    'rate_limit',
    'unsupported_parameter',
  ] as const)('keeps %s fatal', async (code) => {
    const error = new ProviderError(code, 'fatal');
    await expect(
      run({
        async review({ batchNumber }) {
          if (batchNumber === 2) throw error;
          return resultFixture();
        },
      }),
    ).rejects.toBe(error);
  });
  it('fails if nothing succeeded or an unexpected error occurs', async () => {
    const error = new ProviderError('output_truncated', 'short');
    await expect(
      run({
        review: async () => {
          throw error;
        },
      }),
    ).rejects.toBe(error);
    await expect(
      run({
        review: async ({ batchNumber }) => {
          if (batchNumber === 1) throw new Error('broken');
          return resultFixture();
        },
      }),
    ).rejects.toThrow('broken');
  });
  it('restricts Action partial mode to summaries and rejects malformed flags', () => {
    const env = { GITHUB_TOKEN: 'test', ACTION_ALLOW_PARTIAL: 'true' };
    expect(() => parseActionInputs({ ...env, ACTION_POST_COMMENT: 'true' })).toThrow(
      /summary-only/,
    );
    expect(() => parseActionInputs({ ...env, ACTION_METRICS: '1' })).toThrow(/metrics/);
  });
});

describe('bounded context', () => {
  it('excludes ignored, patchless, oversized and out-of-scope files and blocks cross-batch citations', async () => {
    const input = {
      ...pr,
      files: files.map((f, i) =>
        i === 2 ? { ...f, patch: undefined } : i === 3 ? { ...f, patch: 'X'.repeat(200) } : f,
      ),
    };
    const review = vi.fn<ReviewProvider['review']>(async ({ otherPaths }) =>
      resultFixture({ findings: [findingFixture({ file: otherPaths![0], line: null })] }),
    );
    const result = await reviewPullRequest(
      input,
      { review },
      'low',
      {
        ...config,
        ignore: { paths: ['4.ts'] },
        context: { maxFileCharacters: 150, maxFilesPerBatch: 1 },
      },
      20,
      { sinceHead: 'a'.repeat(40), changes: files.slice(0, 5) },
      { batchContext: true },
    );
    expect(review.mock.calls.map(([i]) => i.otherPaths)).toEqual([['1.ts'], ['0.ts']]);
    expect(result.result.findings).toHaveLength(0);
    expect(result.rejectedFindings).toHaveLength(2);
  });
  it('escapes paths, respects the prompt cap and never includes partial names', () => {
    const { pullRequest, batch } = reviewInputFixture;
    const plain = buildReviewPrompt(pullRequest, batch);
    const extra = buildReviewPrompt(pullRequest, batch, [], undefined, [
      'line\nname',
      'x'.repeat(2100),
    ]);
    expect(extra).toContain(JSON.stringify(['line\nname']));
    expect(extra.length - plain.length).toBeLessThanOrEqual(2000);
    const budget = {
      ...DEFAULT_REVIEW_BUDGET,
      maxPromptCharacters:
        plain.length +
        REVIEW_SYSTEM_PROMPT.length +
        DEFAULT_REVIEW_BUDGET.reservedResponseCharacters,
    };
    expect(buildReviewPrompt(pullRequest, batch, [], budget, ['other.ts'])).toBe(plain);
  });
});

describe('provider request limits', () => {
  it.each([
    { maxRetries: '-1' },
    { maxRetries: '11' },
    { maxRetries: '' },
    { timeoutMs: '1.1' },
    { timeoutMs: '2147483648' },
    { timeoutMs: '0' },
    { maxCompletionTokens: '0' },
    { maxCompletionTokens: '1e3' },
    { maxCompletionTokens: '9007199254740992' },
  ])('rejects invalid bounds %j', (settings) => {
    expect(() => createReviewProvider(settings, { openaiApiKey: 'test' })).toThrow(/integer/);
  });
  it('uses explicit retry zero before environment defaults and isolates switched profiles', () => {
    const env = {
      OSS_PR_REVIEWER_MAX_RETRIES: '2',
      OSS_PR_REVIEWER_TIMEOUT_MS: '12345',
      OSS_PR_REVIEWER_PROVIDER: 'anthropic',
    };
    expect(resolveProviderSettings({ maxRetries: '0' }, env)).toMatchObject({
      maxRetries: '0',
      timeoutMs: '12345',
    });
    expect(resolveProviderSettings({ providerName: 'openai' }, env)).toEqual({
      providerName: 'openai',
    });
  });
});

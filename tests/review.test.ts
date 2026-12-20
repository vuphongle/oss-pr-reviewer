import { describe, expect, it, vi } from 'vitest';

import { createBatches, REVIEW_LIMITS } from '../src/review/batching.js';
import { normalizeFiles } from '../src/review/normalize.js';
import { DEFAULT_REVIEW_CONCURRENCY, reviewPullRequest } from '../src/review/reviewer.js';
import { buildReviewPrompt } from '../src/review/prompt.js';
import { deduplicateFindings, filterFindings, severityOrder } from '../src/review/severity.js';
import { findingFixture, pullRequestFixture, resultFixture } from './fixtures.js';
import type { ReviewProvider } from '../src/ai/provider.js';
import { DEFAULT_REPOSITORY_CONFIG, parseRepositoryConfig } from '../src/config/repository.js';

describe('severity and findings', () => {
  it('orders severities deterministically', () =>
    expect(severityOrder).toEqual({ unknown: 0, low: 1, medium: 2, high: 3, critical: 4 }));
  it('filters findings at the requested minimum', () =>
    expect(
      filterFindings(
        [
          findingFixture({ severity: 'low' }),
          findingFixture({ severity: 'critical', title: 'Critical' }),
        ],
        'high',
      ),
    ).toHaveLength(1));
  it('deduplicates identical findings while retaining distinct lines', () =>
    expect(
      deduplicateFindings([findingFixture(), findingFixture(), findingFixture({ line: 12 })]),
    ).toHaveLength(2));
  it('keeps the first position and the first equally severe finding', () => {
    const low = findingFixture({ severity: 'low' });
    const other = findingFixture({ line: null });
    const high = findingFixture();
    const tie = findingFixture({ recommendation: 'Alternative' });
    expect(deduplicateFindings([low, other, high, tie])).toEqual([high, other]);
  });
  it('distinguishes delimiters in paths from delimiters in titles', () => {
    const first = findingFixture({ file: 'a', line: 1, title: '2|missing check' });
    const second = findingFixture({ file: 'a|1', line: 2, title: 'missing check' });
    expect(deduplicateFindings([first, second])).toEqual([first, second]);
  });
});

describe('normalization and batching', () => {
  it('skips binary and patchless files', () => {
    const normalized = normalizeFiles(pullRequestFixture.files);
    expect(normalized.reviewable).toHaveLength(1);
    expect(normalized.skipped.map((file) => file.path)).toEqual([
      'assets/logo.png',
      'src/removed.ts',
    ]);
    expect(normalized.skipped[0]?.reason).toBe('binary asset');
  });
  it('creates multiple deterministic batches', () => {
    const files = Array.from({ length: 3 }, (_, index) => ({
      path: `file-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: 'x'.repeat(10),
    }));
    const { batches } = createBatches(files, {
      ...REVIEW_LIMITS,
      maxDiffSize: 15,
      maxFilesPerBatch: 2,
    });
    expect(batches.map((batch) => batch.files.length)).toEqual([1, 1, 1]);
  });
  it('skips oversized files', () => {
    const { batches, skipped } = createBatches(
      [{ path: 'large.ts', status: 'modified', additions: 1, deletions: 0, patch: 'x'.repeat(31) }],
      { ...REVIEW_LIMITS, maxFileSize: 30 },
    );
    expect(batches).toHaveLength(0);
    expect(skipped[0]?.reason).toContain('exceeds');
  });
  it('skips a single patch that exceeds the overall diff limit', () => {
    const { batches, skipped } = createBatches(
      [{ path: 'huge.ts', status: 'modified', additions: 1, deletions: 0, patch: 'x'.repeat(31) }],
      { maxDiffSize: 30, maxFileSize: 40, maxFilesPerBatch: 8 },
    );
    expect(batches).toHaveLength(0);
    expect(skipped[0]?.reason).toContain('batch limit');
  });
});

describe('review pipeline', () => {
  it('merges, deduplicates, and filters provider findings', async () => {
    const provider: ReviewProvider = {
      review: async () =>
        resultFixture({
          findings: [findingFixture(), findingFixture({ severity: 'low', title: 'Style only' })],
        }),
    };
    const execution = await reviewPullRequest(pullRequestFixture, provider, 'high');
    expect(execution.result.findings).toHaveLength(1);
    expect(execution.skippedFiles).toHaveLength(2);
    expect(execution.reviewedFileCount).toBe(1);
    expect(execution.changedFileCount).toBe(3);
    expect(execution.fileListStatus).toBe('complete');
    expect(execution.truncatedFileCount).toBe(0);
    expect(execution.ignoredFileCount).toBe(0);
    expect(execution.batchCount).toBe(1);
  });

  it('retains critical duplicates before threshold filtering regardless of order', async () => {
    const low = findingFixture({ severity: 'low', title: 'missing authorization check' });
    const critical = findingFixture({ severity: 'critical', recommendation: 'Block access' });
    for (const findings of [
      [low, critical],
      [critical, low],
    ]) {
      const provider = { review: async () => resultFixture({ findings }) };
      const { result } = await reviewPullRequest(pullRequestFixture, provider, 'high');
      expect(result.findings).toEqual([{ ...critical, diffSide: 'new' }]);
      expect(result.riskLevel).toBe('critical');
    }
  });

  it('keeps findings on opposite sides of the same renamed line', async () => {
    const file = {
      ...pullRequestFixture.files[0],
      previousPath: 'old.ts',
      status: 'renamed',
      patch: '@@ -11 +11 @@\n-old\n+new',
    };
    const findings = [findingFixture({ file: file.previousPath }), findingFixture()];
    const { result } = await reviewPullRequest(
      { ...pullRequestFixture, changedFileCount: 1, files: [file] },
      { review: async () => resultFixture({ findings }) },
    );
    expect(result.findings.map(({ file, diffSide }) => [file, diffSide])).toEqual([
      [file.path, 'old'],
      [file.path, 'new'],
    ]);
  });

  it('marks the review incomplete when GitHub returns fewer files than it reports', async () => {
    const provider: ReviewProvider = { review: async () => resultFixture({ findings: [] }) };
    const execution = await reviewPullRequest(
      { ...pullRequestFixture, changedFileCount: 5 },
      provider,
    );

    expect(execution.changedFileCount).toBe(5);
    expect(execution.fileListStatus).toBe('incomplete');
    expect(execution.truncatedFileCount).toBe(2);
    expect(execution.skippedFiles).toHaveLength(2);
  });
  it('returns a useful empty result when no patches are reviewable', async () => {
    const provider: ReviewProvider = { review: async () => resultFixture() };
    const execution = await reviewPullRequest(
      {
        ...pullRequestFixture,
        changedFileCount: 1,
        files: [{ path: 'image.png', status: 'modified', additions: 0, deletions: 0 }],
      },
      provider,
    );
    expect(execution.result.findings).toEqual([]);
    expect(execution.result.summary).toContain('No reviewable');
    expect(execution.reviewedFileCount).toBe(0);
    expect(execution.changedFileCount).toBe(1);
    expect(execution.batchCount).toBe(0);
  });

  it('reports unknown risk when no patches were available for AI review', async () => {
    const provider: ReviewProvider = { review: async () => resultFixture() };
    const execution = await reviewPullRequest(
      {
        ...pullRequestFixture,
        files: [{ path: 'image.png', status: 'modified', additions: 0, deletions: 0 }],
      },
      provider,
    );
    expect(execution.result.riskLevel).toBe('unknown');
  });

  it('derives risk from filtered findings, not raw provider output', async () => {
    const provider: ReviewProvider = {
      review: async () =>
        resultFixture({
          riskLevel: 'critical',
          findings: [findingFixture({ severity: 'low' })],
        }),
    };
    const execution = await reviewPullRequest(pullRequestFixture, provider, 'high');
    expect(execution.result.findings).toEqual([]);
    expect(execution.result.riskLevel).toBe('unknown');
  });

  it('keeps the highest risk from findings that pass the severity filter', async () => {
    const provider: ReviewProvider = {
      review: async () =>
        resultFixture({
          riskLevel: 'low',
          findings: [
            findingFixture({ severity: 'low', title: 'Style' }),
            findingFixture({ severity: 'critical', title: 'Critical' }),
          ],
        }),
    };
    const execution = await reviewPullRequest(pullRequestFixture, provider, 'medium');
    expect(execution.result.findings).toHaveLength(1);
    expect(execution.result.riskLevel).toBe('critical');
  });

  it('passes repository rules and only non-ignored files to the provider', async () => {
    const prompts: string[] = [];
    const review = vi.fn<ReviewProvider['review']>(async (input) => {
      prompts.push(
        buildReviewPrompt(input.pullRequest, input.batch, input.reviewRules, input.reviewBudget),
      );
      return resultFixture({ findings: [] });
    });
    const provider: ReviewProvider = { review };
    const execution = await reviewPullRequest(
      {
        ...pullRequestFixture,
        files: [
          ...pullRequestFixture.files,
          {
            path: 'src/payment.ts',
            status: 'modified',
            additions: 1,
            deletions: 0,
            patch: '+return true;',
          },
        ],
      },
      provider,
      'low',
      parseRepositoryConfig(
        'version: 1\nrules:\n  - id: require-tests\n    description: Changes to source need tests.\nignore:\n  paths: [src/api/**]',
      ),
    );
    expect(execution.skippedFiles).toContainEqual({
      path: 'src/api/account.ts',
      reason: 'ignored by repository configuration',
    });
    expect(review).toHaveBeenCalledWith(
      expect.objectContaining({
        batch: expect.objectContaining({
          files: [expect.objectContaining({ path: 'src/payment.ts' })],
        }),
        reviewRules: [{ id: 'require-tests', description: 'Changes to source need tests.' }],
      }),
    );
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('src/payment.ts');
    expect(prompts[0]).not.toContain('src/api/account.ts');
    expect(prompts[0]).not.toContain('database.get');
  });

  it('limits concurrent provider calls and preserves batch order', async () => {
    const files = Array.from({ length: 10 }, (_, index) => ({
      path: `batch-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: 'x',
    }));
    let active = 0;
    let maxActive = 0;
    const provider: ReviewProvider = {
      review: async ({ batch }) => {
        const index = Number(batch.files[0]?.path.match(/batch-(\d+)/)?.[1]);
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => globalThis.setTimeout(resolve, 10 - index));
        active -= 1;
        return resultFixture({ summary: `batch ${index}`, findings: [] });
      },
    };
    const execution = await reviewPullRequest({ ...pullRequestFixture, files }, provider, 'low', {
      ...DEFAULT_REPOSITORY_CONFIG,
      context: {
        maxFilesPerBatch: 1,
        maxDiffCharacters: 10,
        maxFileCharacters: 10,
        reservedPromptCharacters: 0,
        reservedResponseCharacters: 0,
      },
    });

    expect(maxActive).toBeLessThanOrEqual(DEFAULT_REVIEW_CONCURRENCY);
    expect(execution.result.summary).toBe(
      'batch 0 batch 1 batch 2 batch 3 batch 4 batch 5 batch 6 batch 7 batch 8 batch 9',
    );
  });

  it('preserves the first observed failure when another in-flight batch fails later', async () => {
    const files = ['slow.ts', 'fast.ts'].map((path) => ({ ...pullRequestFixture.files[0], path }));
    const first = new Error('fast batch failed');
    const provider: ReviewProvider = {
      review: async ({ batch }) => {
        if (batch.files[0].path === 'fast.ts') throw first;
        // Let the second worker reject before this earlier batch finishes.
        await Promise.resolve();
        throw new Error('slow batch failed');
      },
    };

    await expect(
      reviewPullRequest({ ...pullRequestFixture, files, changedFileCount: 2 }, provider, 'low', {
        ...DEFAULT_REPOSITORY_CONFIG,
        context: { maxFilesPerBatch: 1 },
      }),
    ).rejects.toBe(first);
  });

  it('stops scheduling new batches after the first provider failure', async () => {
    const files = Array.from({ length: 10 }, (_, index) => ({
      path: `batch-${index}.ts`,
      status: 'modified',
      additions: 1,
      deletions: 0,
      patch: 'x',
    }));
    const calls: number[] = [];
    const provider: ReviewProvider = {
      review: async ({ batch }) => {
        const index = Number(batch.files[0]?.path.match(/batch-(\d+)/)?.[1]);
        calls.push(index);
        if (index === 1) throw new Error('provider failed');
        await new Promise((resolve) => globalThis.setTimeout(resolve, 20));
        return resultFixture({ findings: [] });
      },
    };

    await expect(
      reviewPullRequest({ ...pullRequestFixture, files }, provider, 'low', {
        ...DEFAULT_REPOSITORY_CONFIG,
        context: {
          maxFilesPerBatch: 1,
          maxDiffCharacters: 10,
          maxFileCharacters: 10,
          reservedPromptCharacters: 0,
          reservedResponseCharacters: 0,
        },
      }),
    ).rejects.toThrow('provider failed');
    expect(calls.sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
  });
});

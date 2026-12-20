import { describe, expect, it, vi } from 'vitest';
import { executeReview, executeReviewWithMetadata } from '../src/cli/commands/review.js';
import type { ReviewInput } from '../src/ai/provider.js';
import { pullRequestFixture, resultFixture } from './fixtures.js';

function setup() {
  const source = pullRequestFixture.files[0];
  const pullRequest = {
    ...pullRequestFixture,
    changedFileCount: 7,
    files: [
      ...pullRequestFixture.files,
      { ...source, path: 'src/second.ts' },
      { ...source, path: 'ignored/config.ts' },
      { ...source, path: 'src/large.ts', patch: 'x'.repeat(600) },
    ],
  };
  const github = {
    getPullRequest: vi.fn().mockResolvedValue(pullRequest),
    getFileAtRef: vi
      .fn()
      .mockResolvedValue(
        'version: 1\nignore: { paths: [ignored/**] }\ncontext: { maxFilesPerBatch: 1, maxFileCharacters: 500 }',
      ),
  };
  const review = vi.fn(async (_input: ReviewInput) => resultFixture({ findings: [] }));
  return { url: 'https://github.com/example/project/pull/12', github, provider: { review } };
}

describe('review preview', () => {
  it('uses the same base policy, selection and limits as a review, without exposing patches', async () => {
    const options = setup();
    const raw = await executeReview({ ...options, dryRun: true, outputFormat: 'json' });
    const preview = JSON.parse(raw);
    expect(options.github.getFileAtRef).toHaveBeenCalledWith(
      { owner: 'example', repository: 'project' },
      '.oss-pr-reviewer.yml',
      'base-sha',
    );
    expect(options.provider.review).not.toHaveBeenCalled();
    expect(raw).not.toContain(pullRequestFixture.body);
    expect(raw).not.toContain('getAccount');
    expect(preview).toMatchObject({
      dryRun: true,
      headSha: 'head-sha',
      baseSha: 'base-sha',
      fileListStatus: 'incomplete',
      truncatedFileCount: 1,
      selectedFileCount: 2,
      batchCount: 2,
      ignoredFileCount: 1,
    });
    const { data } = await executeReviewWithMetadata(options);
    expect(preview.skippedFiles).toEqual(data.skippedFiles);
    expect(preview.batches).toEqual(
      options.provider.review.mock.calls.map(([{ batch }]) => batch.files.map((f) => f.path)),
    );
  });
  it('marks zero selected files and incomplete data even when provider settings are invalid', async () => {
    const options = setup();
    options.github.getFileAtRef.mockResolvedValue('version: 1\nignore: { paths: ["**"] }');
    const markdown = await executeReview({
      ...options,
      provider: undefined,
      providerName: 'invalid',
      dryRun: true,
    });
    expect(markdown).toContain('File list: incomplete');
    expect(markdown).toContain('Selected files: 0 of 7');
    expect(markdown).toContain('ignored by repository configuration');
    expect(markdown).not.toContain(pullRequestFixture.body);
    expect(markdown).not.toContain('getAccount');
  });
  it('rejects excessive batches in both modes before any provider calls', async () => {
    const options = { ...setup(), maxBatches: 1 };
    for (const dryRun of [true, false]) {
      await expect(executeReview({ ...options, dryRun })).rejects.toThrow(/requires 2 batches/);
    }
    expect(options.provider.review).not.toHaveBeenCalled();
  });
});

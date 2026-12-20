import { expect, it, vi } from 'vitest';
import { executeReview } from '../src/cli/commands/review.js';
import { GithubClient } from '../src/github/client.js';
import type { ReviewInput } from '../src/ai/provider.js';
import { pullRequestFixture, resultFixture } from './fixtures.js';

const baseline = 'a'.repeat(40);
const head = 'b'.repeat(40);
const comparison = {
  status: 'ahead',
  ahead_by: 2,
  behind_by: 0,
  base_commit: { sha: baseline },
  merge_base_commit: { sha: baseline },
  commits: [{ sha: head }],
  files: [{ filename: 'src/changed.ts', status: 'modified', patch: 'comparison only' }],
};
function setup(overrides = {}) {
  const compare = vi.fn().mockResolvedValue({ data: { ...comparison, ...overrides } });
  const github = new GithubClient({
    octokit: { repos: { compareCommitsWithBasehead: compare } } as never,
    retry: { backoffMs: () => 0 },
  });
  const files = ['src/changed.ts', 'src/old.ts', 'src/excluded.ts', 'src/renamed.ts'].map(
    (path) => ({ ...pullRequestFixture.files[0], path }),
  );
  const pr = {
    ...pullRequestFixture,
    files: [
      ...files,
      { ...files[0], status: 'renamed', path: 'src/new.ts', previousPath: 'private/x.ts' },
    ],
    changedFileCount: 5,
    headSha: head,
  };
  vi.spyOn(github, 'getPullRequest').mockResolvedValue(pr);
  vi.spyOn(github, 'getFileAtRef').mockResolvedValue('version: 1\nignore: { paths: [private/**] }');
  const review = vi.fn(async (_input: ReviewInput) => resultFixture({ findings: [] }));
  const options = {
    repo: 'example/project',
    pr: '12',
    github,
    provider: { review },
    sinceHead: baseline,
  };
  return { compare, options, pr, review };
}

it('selects current PR patches by both comparison paths and honors exclusions across renames', async () => {
  const { compare, options, pr, review } = setup({
    files: [
      ...comparison.files,
      { filename: 'src/moved.ts', previous_filename: 'src/renamed.ts', status: 'renamed' },
      { filename: 'src/excluded.ts', previous_filename: 'private/hidden.ts', status: 'renamed' },
      { filename: 'src/new.ts', status: 'modified' },
      { filename: 'unrelated.ts', status: 'modified' },
    ],
  });
  compare.mockRejectedValueOnce({ status: 502 });
  const preview = JSON.parse(
    await executeReview({ ...options, dryRun: true, outputFormat: 'json' }),
  );
  expect(compare).toHaveBeenCalledTimes(2);
  expect(compare).toHaveBeenLastCalledWith({
    owner: 'example',
    repo: 'project',
    basehead: baseline + '...' + head,
  });
  expect(preview.scopeNotice).toContain(baseline);
  expect(preview.batches).toEqual([['src/changed.ts', 'src/renamed.ts']]);
  expect(preview.ignoredFileCount).toBe(2);
  expect(review).not.toHaveBeenCalled();
  const report = JSON.parse(await executeReview({ ...options, outputFormat: 'json' }));
  expect(report.skippedFiles).toEqual(preview.skippedFiles);
  expect(report.changedFileCount).toBe(5);
  expect(report.reviewedFileCount).toBe(2);
  expect(report.result.summary).toContain(baseline);
  expect(report.result.summary).toContain('Partial review');
  expect(review).toHaveBeenCalledOnce();
  expect(review.mock.calls[0][0].batch.files).toEqual([pr.files[0], pr.files[3]]);
});

it('stops an outdated incremental Action event before comparison or model calls', async () => {
  const { options, compare, review } = setup();
  await expect(executeReview({ ...options, expectedHeadSha: 'c'.repeat(40) })).rejects.toThrow(
    /differs from the event/,
  );
  expect(options.github.getFileAtRef).not.toHaveBeenCalled();
  expect(compare).not.toHaveBeenCalled();
  expect(review).not.toHaveBeenCalled();
});

it('does not compare or call a provider on identical heads', async () => {
  const { options, compare, review } = setup();
  const report = await executeReview({ ...options, sinceHead: head.toUpperCase() });
  expect(report).toContain(head);
  expect(report).toContain('Partial review');
  expect(compare).not.toHaveBeenCalled();
  expect(review).not.toHaveBeenCalled();
});

it('rejects branch names before fetching the PR and incomplete lists before comparing', async () => {
  const { options, compare, review, pr } = setup();
  await expect(executeReview({ ...options, sinceHead: 'main' })).rejects.toThrow(/40-character/);
  expect(options.github.getPullRequest).not.toHaveBeenCalled();
  pr.changedFileCount++;
  await expect(executeReview(options)).rejects.toThrow(/complete PR file list/);
  expect(compare).not.toHaveBeenCalled();
  expect(review).not.toHaveBeenCalled();
});

it.each([
  { status: 'behind' },
  { status: 'diverged' },
  { status: 'identical' },
  { behind_by: 1 },
  { merge_base_commit: { sha: 'other' } },
  { base_commit: { sha: 'different' } },
  { commits: [{ sha: 'different' }] },
  { files: undefined },
  { files: Array(300).fill(comparison.files[0]) },
  { files: [{ filename: 'x', status: 'renamed' }] },
])('fails closed on unverifiable comparison %#', async (overrides) => {
  const { options, review } = setup(overrides);
  await expect(executeReview(options)).rejects.toThrow(/ancestor|comparison/);
  expect(review).not.toHaveBeenCalled();
});
it('does not expose comparison API errors or retry a permission failure', async () => {
  const { options, review, compare } = setup();
  compare.mockRejectedValue({ status: 403, message: 'private' });
  await expect(executeReview(options)).rejects.toThrow(
    /^GitHub denied the request, possibly due to rate limiting\. Use GITHUB_TOKEN and retry later\.$/,
  );
  expect(compare).toHaveBeenCalledOnce();
  expect(review).not.toHaveBeenCalled();
});

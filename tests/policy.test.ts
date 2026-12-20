import { expect, it, vi } from 'vitest';
import { executeReview } from '../src/cli/commands/review.js';
import { parseRepositoryConfig } from '../src/config/repository.js';
import { GithubClient } from '../src/github/client.js';
import { findReviewComment } from '../src/github/comments.js';
import { buildReviewPrompt } from '../src/review/prompt.js';
import { reviewPullRequest } from '../src/review/reviewer.js';
import { pullRequestFixture, resultFixture } from './fixtures.js';

const policy = parseRepositoryConfig('version: 1\nignore:\n  paths: [private/**]');
const renamed = (previousPath: string, path: string) => ({
  ...pullRequestFixture.files[0],
  status: 'renamed',
  previousPath,
  path,
  patch: '@@ -0,0 +1 @@\n+excluded-data',
});

it('skips an excluded rename exactly once and never sends an all-ignored batch', async () => {
  const review = vi.fn();
  const files = [
    renamed('private/a', 'src/a'),
    renamed('src/b', 'private/b'),
    renamed('private/c', 'private/d'),
  ];
  const result = await reviewPullRequest(
    { ...pullRequestFixture, files },
    { review },
    'low',
    policy,
  );
  expect(result.ignoredFileCount).toBe(3);
  expect(result.skippedFiles.map((f) => f.path)).toEqual(['src/a', 'private/b', 'private/d']);
  expect(review).not.toHaveBeenCalled();
});
it('keeps permitted renames and excludes the other patch from the prompt', async () => {
  const files = [
    renamed('private/a', 'src/a'),
    { ...renamed('src/b', 'src/c'), patch: '@@ -0,0 +1 @@\n+allowed-data' },
  ];
  const review = vi.fn().mockResolvedValue(resultFixture({ findings: [] }));
  await reviewPullRequest(
    { ...pullRequestFixture, files, changedFileCount: 2 },
    { review },
    'low',
    policy,
  );
  const [{ pullRequest, batch }] = review.mock.calls[0];
  const prompt = buildReviewPrompt(pullRequest, batch);
  expect(prompt).toContain('allowed-data');
  expect(prompt).not.toMatch(/private\/a|excluded-data/);
});

it.each(
  [
    [],
    { type: 'file' },
    { type: 'file', encoding: 'none', content: '', size: 5000000 },
    { type: 'file', encoding: 'base64', content: 'dmVyc2lvbjogMQ==!', size: 10 },
    { type: 'file', encoding: 'base64', content: 'dmVyc2lvbjogMQ==', size: 99 },
  ].map((data) => ({ data })),
)('stops before sending patches on unreadable policy %#', async ({ data }) => {
  const github = new GithubClient({
    octokit: { repos: { getContent: vi.fn().mockResolvedValue({ data }) } } as never,
  });
  vi.spyOn(github, 'getPullRequest').mockResolvedValue(pullRequestFixture);
  const review = vi.fn();
  await expect(
    executeReview({ repo: 'octo/project', pr: '1', github, provider: { review } }),
  ).rejects.toThrow(/Could not load repository configuration/);
  expect(review).not.toHaveBeenCalled();
});
it('hides upstream details and preserves comment permission guidance', async () => {
  const failure = { status: 422, message: 'private detail' };
  const paginate = vi.fn().mockRejectedValue(failure);
  const github = new GithubClient({
    octokit: { paginate, issues: { listComments: vi.fn() } } as never,
  });
  await expect(github.listComments(pullRequestFixture, 1)).rejects.toThrow(
    /^GitHub rejected an invalid request\.$/,
  );
  await expect(
    findReviewComment({ listComments: vi.fn().mockRejectedValue(failure) }, pullRequestFixture, 1),
  ).rejects.toThrow(/^GitHub comment API request failed\.$/);
  paginate.mockRejectedValue({ status: 403 });
  await expect(findReviewComment(github, pullRequestFixture, 1)).rejects.toThrow(
    /pull-requests: write/,
  );
});

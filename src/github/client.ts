import { Octokit } from '@octokit/rest';
import { Buffer } from 'node:buffer';
import { TextDecoder } from 'node:util';

import type { ChangedFile, PullRequest } from '../types.js';
import type { RepositoryReference } from './types.js';
import type { RepositoryFileReader } from '../config/repository.js';
import type { ReviewComment, ReviewCommentClient } from './comments.js';
import { retry, isRetryable } from '../shared/retry.js';

export interface GithubRetryOptions {
  maxRetries?: number;
  backoffMs?: (attempt: number, error: unknown) => number;
}

interface GithubClientOptions {
  token?: string;
  octokit?: Octokit;
  retry?: GithubRetryOptions;
}

const DEFAULT_MAX_RETRIES = 2;
const MAX_SNAPSHOT_ATTEMPTS = 3;
const exponentialBackoff = (attempt: number): number => Math.min(1000 * 2 ** (attempt - 1), 8000);

export class GithubClient implements RepositoryFileReader, ReviewCommentClient {
  private readonly octokit: Octokit;
  private readonly maxRetries: number;
  private readonly backoffMs: (attempt: number, error: unknown) => number;

  constructor(options: GithubClientOptions = {}) {
    this.octokit =
      options.octokit ??
      new Octokit({
        auth: options.token,
        // Octokit logs even expected 404s for missing policy files. Keep stderr
        // for the application's sanitized diagnostics and opt-in metrics.
        log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      });
    this.maxRetries = options.retry?.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.backoffMs = options.retry?.backoffMs ?? exponentialBackoff;
  }

  private read<T>(operation: () => Promise<T>): Promise<T> {
    return retry(this.maxRetries, this.backoffMs, operation);
  }

  async getPullRequest(reference: RepositoryReference, number: number): Promise<PullRequest> {
    try {
      const parameters = {
        owner: reference.owner,
        repo: reference.repository,
        pull_number: number,
      };
      for (let attempt = 0; attempt < MAX_SNAPSHOT_ATTEMPTS; attempt++) {
        const before = await this.read(() => this.octokit.pulls.get(parameters));
        // Retry the entire pagination on a transient page failure. A failed traversal
        // is discarded, so restarting cannot append duplicate pages to the result.
        const filesResponse = await this.read(() =>
          this.octokit.paginate(this.octokit.pulls.listFiles, { ...parameters, per_page: 100 }),
        );
        const pullResponse = await this.read(() => this.octokit.pulls.get(parameters));
        if (
          before.data.base.sha !== pullResponse.data.base.sha ||
          before.data.head.sha !== pullResponse.data.head.sha ||
          before.data.changed_files !== pullResponse.data.changed_files
        )
          continue;

        return {
          owner: reference.owner,
          repository: reference.repository,
          number,
          title: pullResponse.data.title,
          body: pullResponse.data.body ?? '',
          baseSha: pullResponse.data.base.sha,
          headSha: pullResponse.data.head.sha,
          changedFileCount: pullResponse.data.changed_files,
          files: filesResponse.map((file) => ({
            path: file.filename,
            status: file.status,
            additions: file.additions,
            deletions: file.deletions,
            patch: file.patch,
            previousPath: file.previous_filename,
          })),
        };
      }
    } catch (error) {
      throw normalizeGithubError(error);
    }
    throw new Error(
      'Pull request changed during file acquisition. Retry when its base and head are stable.',
    );
  }

  async comparePaths(
    reference: RepositoryReference,
    baseline: string,
    head: string,
  ): Promise<Pick<ChangedFile, 'path' | 'previousPath'>[]> {
    // One unpaginated response includes the final commit and at most 300 file changes.
    const { data } = await this.read(() =>
      this.octokit.repos.compareCommitsWithBasehead({
        owner: reference.owner,
        repo: reference.repository,
        basehead: `${baseline}...${head}`,
      }),
    ).catch((error) => {
      throw normalizeGithubError(error);
    });
    if (
      data?.status !== 'ahead' ||
      !(data.ahead_by > 0) ||
      data.behind_by !== 0 ||
      data.base_commit?.sha !== baseline ||
      data.merge_base_commit?.sha !== baseline ||
      !Array.isArray(data.commits) ||
      data.commits.at(-1)?.sha !== head
    ) {
      throw new Error('Could not verify --since-head as an ancestor of the current PR head.');
    }
    if (!Array.isArray(data.files) || data.files.length >= 300) {
      throw new Error('GitHub comparison file list missing or potentially truncated at 300 files.');
    }
    return data.files.map((file) => {
      if (
        typeof file?.filename !== 'string' ||
        !file.filename ||
        !file.status ||
        (file.previous_filename !== undefined && typeof file.previous_filename !== 'string') ||
        (file.status === 'renamed' && !file.previous_filename)
      ) {
        throw new Error('GitHub comparison is missing a file path.');
      }
      return { path: file.filename, previousPath: file.previous_filename };
    });
  }

  async getPullRequestHeadSha(reference: RepositoryReference, number: number): Promise<string> {
    try {
      const response = await this.read(() =>
        this.octokit.pulls.get({
          owner: reference.owner,
          repo: reference.repository,
          pull_number: number,
        }),
      );
      return response.data.head.sha;
    } catch (error) {
      throw normalizeGithubError(error);
    }
  }

  async getFileAtRef(
    reference: RepositoryReference,
    path: string,
    ref: string,
  ): Promise<string | undefined> {
    try {
      const response = await retry(this.maxRetries, this.backoffMs, () =>
        this.octokit.repos.getContent({
          owner: reference.owner,
          repo: reference.repository,
          path,
          ref,
        }),
      );
      const file = response.data;
      if (
        !('type' in file) ||
        file.type !== 'file' ||
        file.encoding !== 'base64' ||
        typeof file.content !== 'string'
      ) {
        throw new Error();
      }
      // Buffer.from tolerates malformed base64. Do not parse a partial policy.
      const encoded = file.content.replace(/\s/g, '');
      const bytes = Buffer.from(encoded, 'base64');
      if (bytes.toString('base64') !== encoded || bytes.length !== file.size) throw new Error();
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      const candidate = (error ?? {}) as { status?: number };
      if (candidate.status === 404) return undefined;
      throw normalizeGithubError(error);
    }
  }

  async listComments(
    reference: RepositoryReference,
    pullRequestNumber: number,
  ): Promise<ReviewComment[]> {
    try {
      const comments = await this.read(() =>
        this.octokit.paginate(this.octokit.issues.listComments, {
          owner: reference.owner,
          repo: reference.repository,
          issue_number: pullRequestNumber,
          per_page: 100,
        }),
      );
      return comments.map((comment) => ({
        id: comment.id,
        body: comment.body ?? '',
        htmlUrl: comment.html_url,
        user: comment.user
          ? { type: comment.user.type, login: comment.user.login ?? undefined }
          : undefined,
      }));
    } catch (error) {
      throw normalizeGithubError(error);
    }
  }

  async createComment(
    reference: RepositoryReference,
    pullRequestNumber: number,
    body: string,
  ): Promise<Pick<ReviewComment, 'id' | 'htmlUrl'>> {
    try {
      const response = await this.octokit.issues.createComment({
        owner: reference.owner,
        repo: reference.repository,
        issue_number: pullRequestNumber,
        body,
      });
      return { id: response.data.id, htmlUrl: response.data.html_url };
    } catch (error) {
      throw normalizeGithubError(error);
    }
  }

  async updateComment(
    reference: RepositoryReference,
    pullRequestNumber: number,
    commentId: number,
    body: string,
  ): Promise<Pick<ReviewComment, 'id' | 'htmlUrl'>> {
    try {
      const response = await this.octokit.issues.updateComment({
        owner: reference.owner,
        repo: reference.repository,
        comment_id: commentId,
        body,
      });
      return { id: response.data.id, htmlUrl: response.data.html_url };
    } catch (error) {
      throw normalizeGithubError(error);
    }
  }
}

export function normalizeGithubError(error: unknown): Error {
  const candidate = (error ?? {}) as { status?: number };
  const safe = (message: string) => Object.assign(new Error(message), { status: candidate.status });
  if (candidate.status === 401) return safe('GitHub authentication failed. Check GITHUB_TOKEN.');
  if (candidate.status === 403)
    return safe(
      'GitHub denied the request, possibly due to rate limiting. Use GITHUB_TOKEN and retry later.',
    );
  if (candidate.status === 404)
    return safe('GitHub pull request was not found or is not accessible.');
  if (isRetryable(error)) return safe('GitHub service is temporarily unavailable. Retry later.');
  if (candidate.status === 422) return safe('GitHub rejected an invalid request.');
  return safe('GitHub API request failed.');
}

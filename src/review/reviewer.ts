import type {
  PullRequest,
  RejectedFinding,
  ReviewResult,
  Severity,
  SkippedFile,
} from '../types.js';
import type { RepositoryConfig } from '../config/repository.js';
import { DEFAULT_REPOSITORY_CONFIG, getConfiguredReviewBudget } from '../config/repository.js';
import { createBatches, DEFAULT_REVIEW_BUDGET } from './batching.js';
import type { ReviewBatch } from './batching.js';
import { selectReviewFiles, type IncrementalScope } from './ignore.js';
import { normalizeFiles } from './normalize.js';
import { deduplicateFindings, filterFindings, severityOrder } from './severity.js';
import { validateFindings } from './validate.js';
import { ProviderError } from '../ai/errors.js';
import type { ReviewProvider } from '../ai/provider.js';

export interface ReviewExecution {
  result: ReviewResult;
  skippedFiles: SkippedFile[];
  reviewedFileCount: number;
  changedFileCount: number;
  fileListStatus: 'complete' | 'incomplete';
  truncatedFileCount: number;
  ignoredFileCount: number;
  batchCount: number;
  rejectedFindings?: RejectedFinding[];
  failedBatchCount?: number;
}

export const DEFAULT_REVIEW_CONCURRENCY = 4;
export const DEFAULT_MAX_REVIEW_BATCHES = 20;

export function validateMaxBatches(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error('max-batches must be a positive safe integer.');
  }
}

export function planReview(
  pullRequest: PullRequest,
  repositoryConfig: RepositoryConfig = DEFAULT_REPOSITORY_CONFIG,
  maxBatches = DEFAULT_MAX_REVIEW_BATCHES,
  scope?: IncrementalScope,
) {
  validateMaxBatches(maxBatches);
  const truncatedFileCount = Math.max(0, pullRequest.changedFileCount - pullRequest.files.length);
  const fileListStatus: ReviewExecution['fileListStatus'] =
    pullRequest.changedFileCount === pullRequest.files.length ? 'complete' : 'incomplete';
  const selected = selectReviewFiles(pullRequest.files, repositoryConfig.ignore.paths, scope);
  const normalized = normalizeFiles(selected.files);
  const reviewBudget = getConfiguredReviewBudget(repositoryConfig, DEFAULT_REVIEW_BUDGET);
  const batched = createBatches(normalized.reviewable, reviewBudget);
  if (batched.batches.length > maxBatches) {
    throw new Error(
      `Review requires ${batched.batches.length} batches, exceeding the ${maxBatches} batch limit. No provider requests were made. Narrow the diff or explicitly raise --max-batches.`,
    );
  }
  const skippedFiles = [...selected.skipped, ...normalized.skipped, ...batched.skipped];

  return {
    scopeNotice: scope
      ? `Partial review of current PR patches for files changed since ${scope.sinceHead}.`
      : undefined,
    batches: batched.batches,
    reviewBudget,
    coverage: {
      skippedFiles,
      reviewedFileCount: normalized.reviewable.length - batched.skipped.length,
      changedFileCount: pullRequest.changedFileCount,
      fileListStatus,
      truncatedFileCount,
      ignoredFileCount: selected.ignoredFileCount,
      batchCount: batched.batches.length,
    },
  };
}

export interface BatchOptions {
  batchContext?: boolean;
  allowPartial?: boolean;
}

export async function reviewPullRequest(
  pullRequest: PullRequest,
  provider: ReviewProvider,
  minimumSeverity: Severity = 'low',
  repositoryConfig: RepositoryConfig = DEFAULT_REPOSITORY_CONFIG,
  maxBatches = DEFAULT_MAX_REVIEW_BATCHES,
  scope?: IncrementalScope,
  options: BatchOptions = {},
): Promise<ReviewExecution> {
  const { batches, reviewBudget, coverage, scopeNotice } = planReview(
    pullRequest,
    repositoryConfig,
    maxBatches,
    scope,
  );
  const prefix = scopeNotice ? scopeNotice + '\n\n' : '';
  if (batches.length === 0) {
    return {
      result: {
        summary: scopeNotice
          ? prefix + 'No reviewable text patches in this selection.'
          : 'No reviewable text patches were available in this pull request.',
        riskLevel: 'unknown',
        findings: [],
      },
      ...coverage,
    };
  }

  const { results, failures } = await reviewBatches(
    batches,
    provider,
    pullRequest,
    repositoryConfig.rules,
    reviewBudget,
    options,
  );
  for (const [index, error] of failures) {
    for (const file of batches[index].files) {
      coverage.skippedFiles.push({
        path: file.path,
        reason: `batch ${index + 1} failed (${error.code})`,
      });
      coverage.reviewedFileCount--;
    }
  }
  const warning = failures.length
    ? `Incomplete review. ${failures.length} of ${batches.length} batches failed. Only successful batches contribute to findings and risk.\n\n`
    : '';
  const validated = results.flatMap((result, index) =>
    result ? [validateFindings(result.findings, batches[index])] : [],
  );
  const rejectedFindings = validated.flatMap((result) => result.rejectedFindings);
  const findings = filterFindings(
    deduplicateFindings(validated.flatMap((result) => result.findings)),
    minimumSeverity,
  );
  const riskLevel =
    findings.length === 0
      ? 'unknown'
      : findings.reduce<Severity>(
          (highest, finding) =>
            severityOrder[finding.severity] > severityOrder[highest] ? finding.severity : highest,
          'low',
        );
  const summary = results
    .map((result) => result?.summary.trim())
    .filter(Boolean)
    .join(' ');

  return {
    result: { summary: warning + prefix + summary, riskLevel, findings },
    ...(failures.length && { failedBatchCount: failures.length }),
    ...coverage,
    rejectedFindings,
  };
}

async function reviewBatches(
  batches: ReviewBatch[],
  provider: ReviewProvider,
  pullRequest: PullRequest,
  reviewRules: RepositoryConfig['rules'],
  reviewBudget: ReturnType<typeof getConfiguredReviewBudget>,
  options: BatchOptions,
) {
  const results = new Array<ReviewResult | undefined>(batches.length);
  const errors = new Map<number, ProviderError>();
  let nextIndex = 0;
  let failed = false;
  let firstError: unknown;

  const worker = async (): Promise<void> => {
    while (!failed) {
      const index = nextIndex++;
      if (index >= batches.length) return;

      try {
        results[index] = await provider.review({
          pullRequest,
          batch: batches[index],
          batchNumber: index + 1,
          ...(options.batchContext && {
            otherPaths: batches
              .filter((_, i) => i !== index)
              .flatMap((batch) => batch.files.map((file) => file.path))
              .slice(0, 50),
          }),
          reviewRules,
          reviewBudget,
        });
      } catch (error) {
        if (failed) return;
        if (
          options.allowPartial &&
          error instanceof ProviderError &&
          [
            'timeout',
            'connection',
            'service_unavailable',
            'context_exceeded',
            'output_truncated',
            'invalid_response',
          ].includes(error.code)
        ) {
          errors.set(index, error);
          continue;
        }
        failed = true;
        firstError = error;
        return;
      }
    }
  };

  const workerCount = Math.min(DEFAULT_REVIEW_CONCURRENCY, batches.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  if (failed) throw firstError;
  const failures = [...errors].sort(([a], [b]) => a - b);
  if (failures.length === batches.length) throw failures[0][1];
  return { results, failures };
}

import { writeFile } from 'node:fs/promises';

import { loadConfig } from '../../config/index.js';
import { createReviewProvider } from '../../ai/factory.js';
import { resolveProviderSettings, type ProviderSettings } from '../../config/provider.js';
import type { ReviewProvider } from '../../ai/provider.js';
import { GithubClient } from '../../github/client.js';
import type { RepositoryFileReader } from '../../config/repository.js';
import { parsePullRequestUrl, parseRepository } from '../../github/types.js';
import { renderMarkdown } from '../../report/markdown.js';
import { renderPreview } from '../../report/preview.js';
import { renderJson } from '../../report/json.js';
import {
  DEFAULT_MAX_REVIEW_BATCHES,
  planReview,
  reviewPullRequest,
  validateMaxBatches,
} from '../../review/reviewer.js';
import type { ReviewReportData, Severity } from '../../types.js';
import type { RepositoryConfig } from '../../config/repository.js';
import { getConfiguredMinimumSeverity, loadRepositoryConfig } from '../../config/repository.js';

export type ReportFormat = 'markdown' | 'json';

export interface ReviewCommandOptions extends ProviderSettings {
  repo?: string;
  pr?: string;
  url?: string;
  output?: string;
  outputFormat?: ReportFormat;
  minSeverity?: Severity;
  maxBatches?: number;
  github?: Pick<GithubClient, 'getPullRequest'> & RepositoryFileReader;
  provider?: ReviewProvider;
}

function prepareInput(options: ReviewCommandOptions) {
  const input = resolveInput(options);
  const maxBatches = options.maxBatches ?? DEFAULT_MAX_REVIEW_BATCHES;
  validateMaxBatches(maxBatches);
  const config = loadConfig();
  const github = options.github ?? new GithubClient({ token: config.githubToken });
  return { ...input, maxBatches, config, github };
}

async function loadContext({ repository, number, github }: ReturnType<typeof prepareInput>) {
  const pullRequest = await github.getPullRequest(repository, number);
  const repositoryConfig = await loadRepositoryConfig(github, {
    owner: pullRequest.owner,
    repository: pullRequest.repository,
    ref: pullRequest.baseSha,
  });
  return { pullRequest, repositoryConfig };
}

export async function executeReview(
  options: ReviewCommandOptions & { dryRun?: boolean },
): Promise<string> {
  if (!options.dryRun) return (await executeReviewWithMetadata(options)).report;

  const input = prepareInput(options);
  const { pullRequest, repositoryConfig } = await loadContext(input);
  const plan = planReview(pullRequest, repositoryConfig, input.maxBatches);
  const report = renderPreview(pullRequest, plan, input.maxBatches, options.outputFormat);
  await writeReport(options.output, report);
  return report;
}

export async function executeReviewWithMetadata(
  options: ReviewCommandOptions,
): Promise<{ report: string; data: ReviewReportData }> {
  const input = prepareInput(options);
  const provider =
    options.provider ?? createReviewProvider(resolveProviderSettings(options), input.config);
  const { pullRequest, repositoryConfig } = await loadContext(input);
  const execution = await reviewPullRequest(
    pullRequest,
    provider,
    resolveMinimumSeverity(options.minSeverity, repositoryConfig),
    repositoryConfig,
    input.maxBatches,
  );
  const data: ReviewReportData = { pullRequest, ...execution };
  const report = renderReport(data, options.outputFormat ?? 'markdown');

  await writeReport(options.output, report);
  return { report, data };
}

async function writeReport(output: string | undefined, report: string) {
  if (!output) return;
  try {
    await writeFile(output, report, 'utf8');
  } catch (error) {
    throw new Error(
      `Could not write report to '${output}': ${error instanceof Error ? error.message : 'unknown filesystem error'}`,
    );
  }
}

export function renderReport(
  data: Parameters<typeof renderMarkdown>[0],
  format: ReportFormat,
): string {
  return format === 'json' ? renderJson(data) : renderMarkdown(data);
}

export function resolveMinimumSeverity(
  cliValue: Severity | undefined,
  repositoryConfig: RepositoryConfig,
): Severity {
  return cliValue ?? getConfiguredMinimumSeverity(repositoryConfig);
}

function resolveInput(options: ReviewCommandOptions): {
  repository: ReturnType<typeof parseRepository>;
  number: number;
} {
  if (options.url && (options.repo || options.pr)) {
    throw new Error('Use either --url or the --repo and --pr pair, not both.');
  }
  if (options.url) return parsePullRequestUrl(options.url);
  if (!options.repo || !options.pr)
    throw new Error('Provide either --url or both --repo and --pr.');

  const number = Number(options.pr);
  if (!/^\d+$/.test(options.pr) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`Invalid pull request number '${options.pr}'. Expected a positive integer.`);
  }
  return { repository: parseRepository(options.repo), number };
}

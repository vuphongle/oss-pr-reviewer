import type { planReview } from '../review/reviewer.js';
import type { PullRequest } from '../types.js';

export function renderPreview(
  pullRequest: PullRequest,
  { batches, coverage, scopeNotice }: ReturnType<typeof planReview>,
  maxBatches: number,
  format: 'markdown' | 'json' = 'markdown',
): string {
  // Project only paths and planning metadata. The PR and batches contain raw patches.
  const { reviewedFileCount: selectedFileCount, ...counts } = coverage;
  const paths = batches.map((batch) => batch.files.map((file) => file.path));
  const preview = {
    dryRun: true,
    scopeNotice,
    headSha: pullRequest.headSha,
    baseSha: pullRequest.baseSha,
    ...counts,
    selectedFileCount,
    maxBatches,
    batches: paths,
  };
  if (format === 'json') return JSON.stringify(preview, null, 2) + '\n';

  return [
    '# PR review preview',
    '',
    'No provider requests were made.',
    '',
    ...(scopeNotice ? [scopeNotice, ''] : []),
    `- Head: ${preview.headSha}`,
    `- Base: ${preview.baseSha}`,
    `- File list: ${preview.fileListStatus} (${preview.truncatedFileCount} unavailable)`,
    `- Selected files: ${selectedFileCount} of ${preview.changedFileCount}`,
    `- Batches: ${paths.length} of ${maxBatches} allowed`,
    ...paths.flatMap((files, index) => [
      '',
      `## Batch ${index + 1}`,
      '',
      ...files.map((path) => `    ${JSON.stringify(path)}`),
    ]),
    '',
    '## Skipped files',
    '',
    ...(preview.skippedFiles.length
      ? preview.skippedFiles.map(({ path, reason }) => `    ${JSON.stringify(path)} — ${reason}`)
      : ['None']),
    '',
  ].join('\n');
}

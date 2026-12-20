import picomatch from 'picomatch';

import type { ChangedFile, SkippedFile } from '../types.js';

export interface IgnoredFilesResult {
  files: ChangedFile[];
  skipped: SkippedFile[];
}

export function filterIgnoredFiles(files: ChangedFile[], patterns: string[]): IgnoredFilesResult {
  const { files: kept, skipped } = selectReviewFiles(files, patterns);
  return { files: kept, skipped };
}

export interface IncrementalScope {
  sinceHead: string;
  changes: Pick<ChangedFile, 'path' | 'previousPath'>[];
}

function paths(file: Pick<ChangedFile, 'path' | 'previousPath'>) {
  return file.previousPath ? [file.path, file.previousPath] : [file.path];
}

export function selectReviewFiles(
  files: ChangedFile[],
  patterns: string[],
  scope?: IncrementalScope,
) {
  const isIgnored = patterns.length ? picomatch(patterns) : () => false;
  const changed = new Set<string>();
  const excluded = new Set<string>();
  for (const change of scope?.changes ?? []) {
    // A comparison rename can reveal an excluded path absent from the current PR diff.
    const names = paths(change);
    const ignored = names.some((name) => isIgnored(name));
    for (const name of names) {
      changed.add(name);
      if (ignored) excluded.add(name);
    }
  }
  const kept: ChangedFile[] = [];
  const skipped: SkippedFile[] = [];
  let ignoredFileCount = 0;
  for (const file of files) {
    const names = paths(file);
    if (names.some((name) => isIgnored(name) || excluded.has(name))) {
      skipped.push({ path: file.path, reason: 'ignored by repository configuration' });
      ignoredFileCount++;
    } else if (scope && !names.some((name) => changed.has(name))) {
      skipped.push({ path: file.path, reason: 'outside incremental comparison' });
    } else {
      kept.push(file);
    }
  }
  return { files: kept, skipped, ignoredFileCount };
}

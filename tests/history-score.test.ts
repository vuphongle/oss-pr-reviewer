import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { expect, it } from 'vitest';

const folder = 'examples/evaluation/history';
type Case = { pr: number; head: string; sha256: string; fileCount: number };
type Row = Record<string, unknown>;

function baseline(split = 'development'): Row[] {
  const cases: Case[] = JSON.parse(readFileSync(join(folder, split + '.json'), 'utf8'));
  return cases.flatMap(({ pr, head, sha256, fileCount }) =>
    [1, 2].map((repeat) => ({
      pr,
      repeat,
      head,
      sha256,
      elapsedMs: repeat,
      reviewedFiles: fileCount,
      rejections: 0,
      inputTokens: 2,
      outputTokens: 1,
      costUsd: 0.25,
      findings: [],
    })),
  );
}
function run(rows: unknown, split = 'development', candidate?: Row[]) {
  const dir = mkdtempSync(join(tmpdir(), 'review-history-'));
  try {
    const path = join(dir, 'rows.json');
    writeFileSync(path, JSON.stringify(rows));
    const args = [join(folder, 'score.mjs'), split, path];
    if (candidate) {
      const second = join(dir, 'candidate.json');
      writeFileSync(second, JSON.stringify(candidate));
      args.push(second);
    }
    return spawnSync(process.execPath, args, {
      encoding: 'utf8',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('requires a matching anchor and new side, counts each label once and separates control alerts', () => {
  const rows = baseline();
  const find = (pr: number, repeat: number) =>
    rows.find((r) => r.pr === pr && r.repeat === repeat)!;
  const f = { file: 'src/action/output.ts', line: 9, side: 'new', id: 'summary-size' };
  find(8, 1).findings = [f, { ...f, file: 'src/action/main.ts', line: 27 }];
  find(8, 2).findings = [
    { ...f, side: 'old' },
    { ...f, line: 8 },
    { ...f, file: 'wrong' },
  ];
  find(3, 1).findings = [{ ...f, id: null }];
  find(27, 2).rejections = 2;
  find(27, 2).reviewedFiles = 3;
  const result = run(rows);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    attempts: 6,
    completed: 6,
    completionRate: 1,
    truePositives: 1,
    falsePositives: 5,
    falseNegatives: 3,
    precision: 1 / 6,
    recall: 0.25,
    duplicates: 1,
    unsupportedAnchors: 3,
    diagnosisMatches: 5,
    diagnosedTargets: 2,
    diagnosisAccuracy: 5 / 6,
    diagnosisRecall: 2 / 4,
    fileMatches: 4,
    lineMatches: 2,
    fileAccuracy: 4 / 5,
    lineAccuracy: 2 / 5,
    unmatched: { verifiedNovel: 0, unsupported: 0, invalid: 0, unclassified: 1 },
    controlRuns: 2,
    controlAlerts: 1,
    reviewedFiles: 21,
    changedFiles: 22,
    coverage: 21 / 22,
    rejections: 2,
    meanMs: 1.5,
    p50Ms: 1.5,
    inputTokens: 12,
    outputTokens: 6,
    costUsd: 1.5,
  });
});

it('separates off-target evidence from location rejections without changing strict scores', () => {
  const rows = baseline();
  const finding = { id: null, file: 'src/action/output.ts', line: null, side: null };
  rows[2].findings = [
    {
      ...finding,
      assessment: { kind: 'verifiedNovel', evidence: 'Independent probe reproduced the issue.' },
    },
    { ...finding, assessment: { kind: 'unsupported', evidence: 'No path from the input.' } },
    { ...finding, assessment: { kind: 'invalid', evidence: 'Guard rejects this input.' } },
    finding,
  ];
  rows[2].rejections = 2;
  expect(JSON.parse(run(rows).stdout)).toMatchObject({
    falsePositives: 4,
    falseNegatives: 4,
    rejections: 2,
    diagnosisAccuracy: 0,
    diagnosisRecall: 0,
    fileAccuracy: null,
    lineAccuracy: null,
    unmatched: { verifiedNovel: 1, unsupported: 1, invalid: 1, unclassified: 1 },
  });
});

it.each([
  { id: 'summary-size', kind: 'verifiedNovel', evidence: 'Same issue as the label' },
  { id: null, kind: 'verifiedNovel', evidence: '   ' },
  { id: null, kind: 'guess', evidence: 'No independent assessment' },
])('rejects contradictory or unsubstantiated assessments %#', ({ id, kind, evidence }) => {
  const rows = baseline();
  rows[2].findings = [
    { id, file: 'src/action/output.ts', line: 9, side: 'new', assessment: { kind, evidence } },
  ];
  const result = run(rows);
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe('');
});

it('keeps failed attempts visible without scoring them or assuming zero billing', () => {
  const rows = baseline('held-out');
  const { pr, repeat, head, sha256 } = rows[0];
  rows[0] = { pr, repeat, head, sha256, error: 'timeout', elapsedMs: 100 };
  const result = run(rows, 'held-out');
  expect(JSON.parse(result.stdout)).toMatchObject({
    split: 'held-out',
    attempts: 10,
    completed: 9,
    completionRate: 0.9,
    failures: [{ pr, repeat, elapsedMs: 100 }],
    precision: null,
    recall: 0,
    falseNegatives: 6,
    p50Ms: 2,
    meanMs: 14 / 9,
    inputTokens: null,
    outputTokens: null,
    costUsd: null,
  });
});

it('keeps unknown usage separate from measured zero', () => {
  const rows = baseline();
  Object.assign(rows[0], { inputTokens: null, costUsd: null, outputTokens: 0 });
  expect(JSON.parse(run(rows).stdout)).toMatchObject({
    inputTokens: null,
    outputTokens: 5,
    costUsd: null,
  });
});

it.each([
  (rows: Row[]) => rows.pop(),
  (rows: Row[]) => rows.push(rows[0]),
  (rows: Row[]) => {
    rows[0].head = 'wrong';
  },
  (rows: Row[]) => {
    rows[0].sha256 = 'wrong';
  },
  (rows: Row[]) => {
    rows[0].reviewedFiles = 100;
  },
  (rows: Row[]) => {
    rows[0].rejections = -1;
  },
  (rows: Row[]) => {
    rows[0].findings = [{ id: 'wrong', file: 'file', line: null, side: null }];
  },
])('rejects unreliable input %# instead of producing a partial score', (change) => {
  const rows = baseline();
  change(rows);
  const result = run(rows);
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe('');
});

function failed({ pr, repeat, head, sha256 }: Row): Row {
  return { pr, repeat, head, sha256, elapsedMs: 100, error: 'timeout' };
}

it('pairs by PR and repeat while keeping all attempts in the individual results', () => {
  const before = baseline();
  const after = baseline().reverse();
  before[2] = failed(before[2]);
  after[0] = failed(after[0]);
  after[3].findings = [{ id: 'summary-size', file: 'src/action/output.ts', line: 9, side: 'new' }];
  const result = run(before, 'development', after);
  expect(JSON.parse(result.stdout)).toMatchObject({
    baseline: { completed: 5, falseNegatives: 3, costUsd: null },
    candidate: { completed: 5, truePositives: 1, diagnosisMatches: 1, costUsd: null },
    paired: {
      baseline: { completed: 4, falseNegatives: 2, meanMs: 1.5, costUsd: 1 },
      candidate: {
        completed: 4,
        truePositives: 0,
        diagnosisMatches: 0,
        falseNegatives: 2,
        meanMs: 1.5,
        costUsd: 1,
      },
    },
  });
  after[3].reviewedFiles = 1000;
  expect(run(before, 'development', after).status).not.toBe(0);
});

it('leaves rates and measurements unavailable when there are no completed pairs', () => {
  const result = run(baseline(), 'development', baseline().map(failed));
  const empty = {
    completed: 0,
    completionRate: null,
    precision: null,
    recall: null,
    diagnosisAccuracy: null,
    diagnosisRecall: null,
    fileAccuracy: null,
    lineAccuracy: null,
    meanMs: null,
    costUsd: null,
  };
  expect(JSON.parse(result.stdout).paired).toMatchObject({ baseline: empty, candidate: empty });
});

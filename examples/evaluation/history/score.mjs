// Score one adjudicated split offline. Never infer a diagnosis from generated text.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { z } from 'zod';

const count = z.number().int().nonnegative();
const common = {
  pr: count.positive(),
  repeat: z.union([z.literal(1), z.literal(2)]),
  head: z.string(),
  sha256: z.string(),
  elapsedMs: z.number().nonnegative(),
};
const finding = z.strictObject({
  id: z.string().min(1).nullable(),
  file: z.string().min(1),
  line: count.positive().nullable(),
  side: z.enum(['old', 'new']).nullable(),
});
const record = z.union([
  z.strictObject({ ...common, error: z.string().min(1) }),
  z.strictObject({
    ...common,
    inputTokens: count.nullable(),
    outputTokens: count.nullable(),
    costUsd: z.number().nonnegative().nullable(),
    reviewedFiles: count,
    rejections: count,
    findings: z.array(finding),
  }),
]);

const ratio = (a, b) => (b === 0 ? null : a / b);

const keyOf = (row) => row.pr + '/' + row.repeat;

function score(cases, rows, pairedKeys) {
  const pending = new Set(cases.flatMap((c) => [c.pr + '/1', c.pr + '/2']));
  const completed = [];
  const failures = [];
  let truePositives = 0,
    falsePositives = 0,
    falseNegatives = 0;
  let duplicates = 0,
    unsupportedAnchors = 0,
    changedFiles = 0,
    controlRuns = 0,
    controlAlerts = 0;
  for (const row of rows) {
    const ref = cases.find((c) => c.pr === row.pr);
    const key = keyOf(row);
    if (!ref || row.head !== ref.head || row.sha256 !== ref.sha256 || !pending.delete(key)) {
      throw new Error('Unknown, mismatched or repeated case ' + key);
    }
    if (pairedKeys && !pairedKeys.has(key)) continue;
    if ('error' in row) {
      failures.push({ pr: row.pr, repeat: row.repeat, elapsedMs: row.elapsedMs });
      continue;
    }
    if (
      row.reviewedFiles > ref.fileCount ||
      (!row.reviewedFiles && (row.findings.length || row.rejections))
    ) {
      throw new Error('Inconsistent file counts for ' + key);
    }
    completed.push(row);
    changedFiles += ref.fileCount;
    if (!ref.expected.length) {
      controlRuns++;
      if (row.findings.length) controlAlerts++;
    }
    const matched = new Set();
    for (const { id, file, line, side } of row.findings) {
      if (id === null) continue;
      const label = ref.expected.find((item) => item.id === id);
      if (!label) throw new Error('Unknown diagnosis for ' + key);
      if (
        side !== 'new' ||
        !Object.hasOwn(label.anchors, file) ||
        !label.anchors[file].includes(line)
      ) {
        unsupportedAnchors++;
      } else if (matched.has(id)) {
        duplicates++;
      } else {
        matched.add(id);
      }
    }
    truePositives += matched.size;
    falsePositives += row.findings.length - matched.size;
    falseNegatives += ref.expected.length - matched.size;
  }
  if (pending.size) throw new Error('Missing case(s) ' + [...pending].join(', '));
  const sum = (field) => completed.reduce((n, row) => n + row[field], 0);
  const total = (field) =>
    n && !failures.length && completed.every((row) => row[field] != null) ? sum(field) : null;
  const times = completed.map((row) => row.elapsedMs).sort((a, b) => a - b);
  const n = completed.length;
  const reviewedFiles = sum('reviewedFiles');
  return {
    attempts: n + failures.length,
    completed: n,
    completionRate: ratio(n, n + failures.length),
    failures,
    truePositives,
    falsePositives,
    falseNegatives,
    precision: ratio(truePositives, truePositives + falsePositives),
    recall: ratio(truePositives, truePositives + falseNegatives),
    duplicates,
    unsupportedAnchors,
    controlRuns,
    controlAlerts,
    reviewedFiles,
    changedFiles,
    coverage: ratio(reviewedFiles, changedFiles),
    rejections: sum('rejections'),
    meanMs: ratio(sum('elapsedMs'), n),
    p50Ms: n ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2 : null,
    inputTokens: total('inputTokens'),
    outputTokens: total('outputTokens'),
    costUsd: total('costUsd'),
  };
}

function readRecords(path) {
  let input;
  try {
    input = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Could not read results as JSON.');
  }
  const data = z.array(record).safeParse(input);
  if (!data.success) throw new Error('Invalid adjudication records. Check the history README.');
  return data.data;
}

const [split, path, candidatePath] = process.argv.slice(2);
if (![4, 5].includes(process.argv.length) || !['development', 'held-out'].includes(split)) {
  throw new Error('Expected development or held-out followed by one or two results files.');
}
const cases = JSON.parse(readFileSync(new URL('./' + split + '.json', import.meta.url), 'utf8'));
const baseline = readRecords(path);
const before = score(cases, baseline);
let result = { split, ...before };
if (candidatePath !== undefined) {
  const candidate = readRecords(candidatePath);
  const after = score(cases, candidate);
  // Both inputs have passed full validation, including rows outside the intersection.
  const complete = (row) => !('error' in row);
  const keys = new Set(baseline.filter(complete).map(keyOf));
  const pairedKeys = new Set(
    candidate
      .filter(complete)
      .map(keyOf)
      .filter((key) => keys.has(key)),
  );
  result = {
    split,
    baseline: before,
    candidate: after,
    paired: {
      baseline: score(cases, baseline, pairedKeys),
      candidate: score(cases, candidate, pairedKeys),
    },
  };
}
process.stdout.write(JSON.stringify(result, null, 2) + '\n');

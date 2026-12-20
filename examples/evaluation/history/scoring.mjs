import { z } from 'zod';

const count = z.number().int().nonnegative();
const common = {
  pr: count.positive(),
  repeat: z.union([z.literal(1), z.literal(2)]),
  head: z.string(),
  sha256: z.string(),
  elapsedMs: z.number().nonnegative(),
};
const location = {
  file: z.string().min(1),
  line: count.positive().nullable(),
  side: z.enum(['old', 'new']).nullable(),
};
const assessment = z.strictObject({
  kind: z.enum(['verifiedNovel', 'unsupported', 'invalid']),
  evidence: z.string().trim().min(1),
});
const finding = z.union([
  z.strictObject({ ...location, id: z.string().min(1) }),
  z.strictObject({ ...location, id: z.null(), assessment: assessment.optional() }),
]);
export const record = z.union([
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

export const keyOf = (row) => row.pr + '/' + row.repeat;

export function score(cases, rows, pairedKeys) {
  const pending = new Set(cases.flatMap((c) => [c.pr + '/1', c.pr + '/2']));
  const completed = [];
  const failures = [];
  let truePositives = 0,
    falsePositives = 0,
    falseNegatives = 0;
  let diagnosisMatches = 0,
    diagnosedTargets = 0,
    fileMatches = 0,
    lineMatches = 0;
  const unmatched = { verifiedNovel: 0, unsupported: 0, invalid: 0, unclassified: 0 };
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
    const diagnosed = new Set();
    for (const { id, file, line, side, assessment } of row.findings) {
      if (id === null) {
        unmatched[assessment?.kind ?? 'unclassified']++;
        continue;
      }
      const label = ref.expected.find((item) => item.id === id);
      if (!label) throw new Error('Unknown diagnosis for ' + key);
      diagnosisMatches++;
      diagnosed.add(id);
      const correctFile = Object.hasOwn(label.anchors, file);
      if (correctFile) fileMatches++;
      if (!correctFile || side !== 'new' || !label.anchors[file].includes(line)) {
        unsupportedAnchors++;
        continue;
      }
      lineMatches++;
      if (matched.has(id)) duplicates++;
      else matched.add(id);
    }
    diagnosedTargets += diagnosed.size;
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
    diagnosisMatches,
    diagnosedTargets,
    diagnosisAccuracy: ratio(diagnosisMatches, truePositives + falsePositives),
    diagnosisRecall: ratio(diagnosedTargets, truePositives + falseNegatives),
    fileMatches,
    fileAccuracy: ratio(fileMatches, diagnosisMatches),
    lineMatches,
    lineAccuracy: ratio(lineMatches, diagnosisMatches),
    unmatched,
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

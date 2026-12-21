// Recompute the published observations locally. No network access or credentials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import process from 'node:process';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const cases = JSON.parse(read('cases.json'));
const expanded = process.argv[2] === '--six';
assert(process.argv.length === (expanded ? 3 : 2), 'Usage: node score.mjs [--six]');
const runs = read(expanded ? 'six-models.jsonl' : 'runs.jsonl')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const targets = new Map(
  ['development', 'held-out']
    .flatMap((name) => JSON.parse(read('../history/' + name + '.json')))
    .map((c) => [c.pr, c]),
);
// USD per million tokens for uncached input, cache reads, 5-minute writes and output.
const rates = {
  'deepseek/deepseek-v4.1-flash': [0.0198, 0.000396, 0, 0.0984],
  'qwen/qwen4-max': [1.0395, 0.051975, 1.299375, 3.1185],
  'anthropic/claude-haiku-5-5': [0.0833, 0.00833, 0.104125, 0.4165],
  'anthropic/claude-sonnet-5-5': [1.67, 0.0835, 2.0875, 8.33],
  'openai/gpt-6.2-sol': [1.28, 0.064, 0, 6.4],
  'zhipu/glm-5.3-flash': [0.04155, 0.00831, 0, 0.178],
};
const prices = expanded
  ? rates
  : {
      deepseek: rates['deepseek/deepseek-v4.1-flash'],
      qwen: rates['qwen/qwen4-max'],
    };
const models = Object.keys(prices);
const repeats = expanded ? [1] : [1, 2, 3];
const groups = ['small', 'medium', 'control', 'large', 'xl'];
const byPr = new Map(cases.map((c) => [c.pr, c]));
const key = (r) => [r.pr, r.repeat, r.model].join('/');
const pending = new Set(
  cases.flatMap((c) =>
    models.flatMap((model) => repeats.map((repeat) => key({ ...c, model, repeat }))),
  ),
);
assert.equal(byPr.size, 14);
assert.equal(pending.size, 84);
for (const r of runs) {
  assert(pending.delete(key(r)), 'Unexpected or duplicate review ' + key(r));
  const c = byPr.get(r.pr);
  assert(groups.includes(c.group));
  if (targets.has(r.pr)) assert.equal(c.sha256, targets.get(r.pr).sha256);
  assert(r.calls.length > 0 && r.calls.length <= c.batchDigests.length);
  assert(r.calls.every((call, i) => call.batch === i + 1));
  for (const call of r.calls) {
    if (call.input == null) continue;
    assert(call.cached + (call.write ?? 0) <= call.input);
  }
  if (!r.error) {
    assert.equal(r.calls.length, c.batchDigests.length);
    assert(r.calls.every((call) => call.finish === 'stop'));
    assert(r.retained >= (r.diagnoses?.length ?? 0));
  }
}
assert.equal(pending.size, 0, 'Missing reviews');

function quality(rows) {
  let expected = 0,
    diagnosed = 0,
    exact = 0,
    findings = 0;
  for (const row of rows) {
    if (!['small', 'medium'].includes(byPr.get(row.pr).group)) continue;
    const labels =
      row.pr === 13
        ? [{ id: 'stale-comment', anchors: { 'src/action/comment.ts': [13, 14] } }]
        : targets.get(row.pr).expected;
    expected += labels.length;
    if (row.error) continue;
    findings += row.retained;
    const seen = new Set(),
      hits = new Set();
    for (const claim of row.diagnoses) {
      const label = labels.find((l) => l.id === claim.id);
      assert(label);
      seen.add(label.id);
      if (claim.side === 'new' && label.anchors[claim.file]?.includes(claim.line))
        hits.add(label.id);
    }
    diagnosed += seen.size;
    exact += hits.size;
  }
  return { expected, diagnosed, exact, findings };
}

const completed = new Set(runs.filter((r) => !r.error).map(key));
for (const model of models) {
  const attempts = runs.filter((r) => r.model === model);
  const reports = attempts.filter((r) => !r.error);
  const pairs = reports.filter((r) => models.every((m) => completed.has(key({ ...r, model: m }))));
  const control = reports.filter((r) => byPr.get(r.pr).group === 'control');
  const calls = attempts.flatMap((r) => r.calls);
  const metered = calls.filter((c) => c.input != null);
  const sum = (field, rows = calls) =>
    rows.length && rows.every((c) => Number.isInteger(c[field]))
      ? rows.reduce((n, c) => n + c[field], 0)
      : null;
  const input = sum('input'),
    cached = sum('cached'),
    output = sum('output');
  const written = expanded ? sum('write') : 0;
  const [prompt, cache, write, completion] = prices[model];
  const estimate = (input, cached, written, output) =>
    [input, cached, written, output].includes(null)
      ? null
      : ((input - cached - written) * prompt +
          cached * cache +
          written * write +
          output * completion) /
        1e6;
  const times = reports.map((r) => r.ms).sort((a, b) => a - b);
  const n = reports.length;
  const completeByGroup = Object.fromEntries(
    groups.map((g) => [g, reports.filter((r) => byPr.get(r.pr).group === g).length]),
  );
  const result = {
    model,
    reviews: attempts.length,
    completed: n,
    completeByGroup,
    errors: attempts
      .filter((r) => r.error)
      .reduce((counts, r) => {
        counts[r.error] = (counts[r.error] ?? 0) + 1;
        return counts;
      }, {}),
    medianMs: n ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2 : null,
    calls: calls.length,
    truncated: calls.filter((c) => c.finish === 'length').length,
    allReasoningTruncations: calls.filter((c) => c.finish === 'length' && c.reasoning === c.output)
      .length,
    input,
    cached,
    ...(expanded && { written }),
    output,
    reasoning: sum('reasoning'),
    usd: estimate(input, cached, written, output),
    ...(expanded && {
      meteredCalls: metered.length,
      meteredUsd: estimate(
        sum('input', metered),
        sum('cached', metered),
        sum('write', metered),
        sum('output', metered),
      ),
    }),
    reviewed: reports.reduce((s, r) => s + byPr.get(r.pr).reviewable, 0),
    changed: reports.reduce((s, r) => s + byPr.get(r.pr).files, 0),
    rejected: reports.reduce((s, r) => s + r.rejected, 0),
    controlAlerts: control.filter((r) => r.retained > 0).length,
    attemptsQuality: quality(attempts),
    completedQuality: quality(reports),
    pairedReviews: pairs.length,
    pairedQuality: quality(pairs),
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

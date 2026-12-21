// Offline verification. No network access or model credentials required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const cases = JSON.parse(read('../tokenease/cases.json'));
const probes = JSON.parse(read('probes.json'));
const rows = read('observations.jsonl')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const models = [...new Set(rows.map((row) => row.model))].sort();
assert.equal(models.length, 6);
const keys = new Set();
const count = (value) => Number.isSafeInteger(value) && value >= 0;
for (const r of rows) {
  const key = [r.arm, r.model, r.pr].join('/');
  assert(!keys.has(key), key);
  keys.add(key);
  const probe = probes.find((p) => p.pr.number === r.pr);
  const snapshot = cases.find((c) => c.pr === r.pr);
  const planned = probe ? 1 : snapshot.batchDigests.length;
  assert(count(r.ms) && count(r.calls) && r.calls > 0 && r.calls <= planned, key);
  assert(count(r.metered) && r.metered <= r.calls, key);
  if (r.metered === r.calls) assert(count(r.input) && count(r.output), key);
  assert(
    [
      'full',
      'partial',
      'invalid_response',
      'output_truncated',
      'timeout',
      'service_unavailable',
      'connection',
    ].includes(r.status),
    key,
  );
  if (r.status === 'full' || r.status === 'partial') {
    assert.equal(r.calls, planned, key);
    assert(count(r.retained) && count(r.rejected) && count(r.reviewed), key);
    if (snapshot && r.status === 'full') assert.equal(r.reviewed, snapshot.reviewable, key);
    if (r.status === 'partial')
      assert(r.arm === 'extended' && r.reviewed > 0 && r.reviewed < snapshot.reviewable, key);
  } else assert(!('retained' in r), key);
  if (probe) {
    assert(Object.hasOwn(probe.digests, r.arm), key);
    assert.equal(r.status, 'full', key);
    assert(count(r.testAlerts) && r.testAlerts <= r.retained, key);
    if (r.arm.startsWith('mutation')) {
      assert(r.diagnosis === null || (r.retained > 0 && r.diagnosis.length === 3), key);
      r.located = Boolean(
        r.diagnosis &&
        r.diagnosis[0] === probe.path &&
        r.diagnosis[1] === probe.line &&
        r.diagnosis[2] === 'new',
      );
    }
  } else {
    assert(['object', 'context', 'schema', 'extended'].includes(r.arm), key);
    if (['schema', 'extended'].includes(r.arm)) assert(planned > 1, key);
  }
}
for (const model of models) {
  for (const { pr, batchDigests } of cases) {
    const expected = ['object', 'context'];
    if (batchDigests.length > 1) {
      expected.push('schema');
      if (['anthropic/claude-sonnet-5-5', 'google/gemini-4-neon', 'qwen/qwen4-max'].includes(model))
        expected.push('extended');
    }
    for (const arm of expected)
      assert(keys.has([arm, model, pr].join('/')), [arm, model, pr].join('/'));
  }
  for (const { pr, digests } of probes)
    for (const arm of Object.keys(digests)) assert(keys.has([arm, model, pr.number].join('/')));
}
const sum = (group, k) => group.reduce((n, r) => n + r[k], 0);
function stats(group) {
  const full = group.filter((r) => r.status === 'full');
  const times = full.map((r) => r.ms).sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  return {
    reviews: group.length,
    full: full.length,
    partial: group.filter((r) => r.status === 'partial').length,
    invalid: group.filter((r) => r.status === 'invalid_response').length,
    timeouts: group.filter((r) => r.status === 'timeout').length,
    truncated: group.filter((r) => r.status === 'output_truncated').length,
    medianFullMs: times.length
      ? (times[mid] + times[Math.floor((times.length - 1) / 2)]) / 2
      : null,
    calls: sum(group, 'calls'),
    metered: sum(group, 'metered'),
    input: group.every((r) => count(r.input)) ? sum(group, 'input') : null,
    output: group.every((r) => count(r.output)) ? sum(group, 'output') : null,
  };
}
const arms = {};
for (const arm of ['object', 'context', 'schema', 'extended']) {
  const group = rows.filter((r) => r.arm === arm);
  arms[arm] = {
    total: stats(group),
    models: Object.fromEntries(
      models.map((model) => [model, stats(group.filter((r) => r.model === model))]),
    ),
  };
}
const quality = {};
for (const view of ['source', 'tests']) {
  const mutated = rows.filter((r) => r.arm === 'mutation-' + view);
  const controls = rows.filter((r) => r.arm === 'original-' + view);
  const all = [...mutated, ...controls];
  const located = mutated.filter((r) => r.located).length;
  const retained = sum(all, 'retained');
  quality[view] = {
    ...stats(all),
    diagnoses: mutated.filter((r) => r.diagnosis).length,
    targets: mutated.length,
    located,
    retained,
    strictPrecision: retained ? located / retained : null,
    strictRecall: located / mutated.length,
    controlAlerts: controls.filter((r) => r.retained).length,
    testAlerts: sum(all, 'testAlerts'),
    rejected: sum(all, 'rejected'),
  };
}
process.stdout.write(JSON.stringify({ total: stats(rows), arms, quality }, null, 2) + '\n');

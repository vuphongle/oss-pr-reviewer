# Reasoning effort and structured reviews

TokenEase provided API credits. We replayed [14 frozen public PRs](../tokenease/cases.json) on 29 December 2026 through the OpenAI-compatible Chat Completions route. The findings apply to these route and model combinations on that date.

## Results

DeepSeek completed every review at default effort and with `none`. Explicit `low` completed just one. Qwen delivered one more report with `low` than with the default. Sonnet still returned unparseable content after a normal stop.

| Model               | Format      | Effort  | Full PRs | Calls | Invalid JSON | Schema errors | Truncated | Timeout |
| ------------------- | ----------- | ------- | -------: | ----: | -----------: | ------------: | --------: | ------: |
| Sonnet 5.5          | json-object | default |     2/14 |    22 |           17 |             0 |         0 |       1 |
| Sonnet 5.5          | json-schema | default |     2/14 |    22 |            8 |             0 |         2 |      10 |
| DeepSeek V4.1 Flash | json-schema | default |    14/14 |    23 |            0 |             0 |         0 |       0 |
| DeepSeek V4.1 Flash | json-schema | none    |    14/14 |    23 |            0 |             0 |         0 |       0 |
| DeepSeek V4.1 Flash | json-schema | low     |     1/14 |    22 |            0 |             0 |        21 |       0 |
| Qwen4 Max           | json-schema | default |     9/14 |    22 |            0 |             0 |        10 |       0 |
| Qwen4 Max           | json-schema | low     |    10/14 |    22 |            0 |             0 |         7 |       0 |

Only the full PRs column counts reviews. The remaining numeric columns count individual API requests. The seven comparisons plus one Qwen `none` probe totaled 99 reviews and 157 requests. The probe is outside the table.

## Reading the results

- **Sonnet.** The [previous object-mode run](../tokenease/six-models.md) had 17 normally finished responses that failed JSON parsing. The new object-mode run also had 17 such failures. Strict schema had fewer parse failures but ten requests timed out and the same number of PRs completed. A parseable object still has to pass local schema validation. For example, the new object-mode review of #27 located the overwritten error at line 110, while #13 and #8 returned `stop` with unparseable JSON.
- **Qwen.** The catalog returned `supports_reasoning: true`. A separate `none` probe on #27 returned HTTP 400 (code 40001). We stopped that setting after one request. The same input completed both with `low` and with the field omitted. A reasoning capability flag alone cannot tell a client which levels it can send.
- **DeepSeek.** On #27, `low` ended with `length` after 4,096 reported output tokens, all attributed to reasoning. The request specified `max_tokens: 8192`. Both omitted effort and `none` delivered a report and reported zero reasoning tokens. A larger requested cap does not guarantee the route will use it.

## Two checks on interpretation

Delivery did not guarantee the right diagnosis. On #27, both Qwen settings identified the overwrite at `src/review/reviewer.ts:110`. DeepSeek delivered reports with default effort and `none`, but neither located that defect. On #4, both Qwen reports described treating non-file responses as absent policy. The default report cited line 70. The low-effort report cited line 74, outside the [accepted range](../history/held-out.json). These examples do not estimate accuracy across the whole set.

In a separate repeat on pretty-bytes #61, Sonnet returned a valid review in object mode. With strict schema the same single-batch PR returned HTTP 200 and `stop` with 103 trimmed characters and no JSON object. That response failed parsing. These two extra requests are excluded from the table.

## Protocol

The [review implementation](https://github.com/vuphongle/oss-pr-reviewer/commit/0eb1a6c8a1c0907de41cd658aa47e3898c14aa96) used the same 14 SHA-256-verified inputs as the [previous study](README.md). Each setting had one attempt per PR with a 20-file batch limit, low minimum severity, 8,192 output tokens, 180 seconds per request, zero retries, no sampling overrides and no partial results. Each full comparison planned 23 batches. We matched the serialized batch requests to the previous study’s recorded digests after excluding the model ID and new effort field. Each request used a single model. The model IDs in the data are the requested IDs.

Sonnet object mode used `json_object` without cross-batch paths. All other groups used strict JSON Schema with bounded path context. The nine single-batch PRs had no other paths. On the five larger PRs the Sonnet comparison changes both format and context. Within each DeepSeek and Qwen comparison only `reasoning_effort` changed. Default means the field was absent.

A full report required every planned batch to finish normally, pass local validation, cover all eligible files and render as Markdown and JSON. Two input patches were ineligible under the [existing file limits](../tokenease/README.md#patch-size-and-coverage). A failed batch can stop later requests. Output counts already include reported reasoning. Missing usage stays null.

Calls ran concurrently, so queueing and cache conditions varied. These measurements describe report delivery. They cannot establish model quality or infer an internal routing policy. Package smoke tests are excluded.

## Recompute

The [sanitized observations](reasoning.jsonl) contain one row per attempted review with batch outcomes in schedule order. The separate Qwen probe is included. Input patches, prompts, request IDs and response text are excluded.

From the repository root, run the following with Node.js 20 or newer. The columns after the profile are full reports, attempts, calls, invalid JSON, schema failures, truncations and timeouts.

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => readFileSync('examples/evaluation/' + path, 'utf8');
const cases = JSON.parse(read('tokenease/cases.json'));
const rows = read('reliability/reasoning.jsonl').trim().split('\n').map(line => JSON.parse(line));
const groups = new Map();
for (const row of rows) {
  const key = [row.model, row.format, row.effort].join(' ');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(row);
}
assert.equal(groups.size, 8);
for (const [name, group] of groups) {
  const pilot = name === 'qwen/qwen4-max json-schema none';
  const pending = new Set(pilot ? [27] : cases.map(c => c.pr));
  for (const row of group) {
    assert(pending.delete(row.pr));
    const input = cases.find(c => c.pr === row.pr);
    assert(row.calls.length > 0 && row.calls.length <= input.batchDigests.length);
    const success = row.calls.every(c => c.result === 'ok' && c.finish === 'stop');
    assert.equal(success, row.status === 'full');
    if (success) {
      assert.equal(row.calls.length, input.batchDigests.length);
      assert.equal(row.reviewed, input.reviewable);
    }
  }
  assert.equal(pending.size, 0);
  const calls = group.flatMap(r => r.calls);
  const count = result => calls.filter(c => c.result === result).length;
  console.log(name, group.filter(r => r.status === 'full').length, group.length,
    calls.length, count('invalid_json'), count('invalid_schema'), count('output_truncated'), count('timeout'));
}
JS
```

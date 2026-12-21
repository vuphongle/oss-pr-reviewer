# Review reliability on public pull requests

TokenEase provided evaluation credits. We used its OpenAI-compatible Chat Completions route. These observations describe the requested model IDs and gateway behavior on 21 December 2026. They do not establish native API behavior.

## How often did the reviewer deliver a complete report?

**72 of 84 reviews completed with strict schemas and path context, up from 57 of 84 in JSON object mode.** The largest difference came from Sonnet. The output cap was the first reported failure on 11 reviews in each configuration. The separate regression probes below measure defect detection.

| Model               | v0.5.0 object | v0.6.0 schema + paths | Schema only, large PRs | Higher limits, large PRs |
| ------------------- | ------------: | --------------------: | ---------------------: | -----------------------: |
| Claude Sonnet 5.5   |          0/14 |                 11/14 |                    2/5 |                      4/5 |
| DeepSeek V4.1 Flash |         11/14 |                 13/14 |                    5/5 |                        — |
| GPT-6.2 Sol         |         13/14 |                 14/14 |                    5/5 |                        — |
| GPT-6.3 Astra       |         14/14 |                 14/14 |                    5/5 |                        — |
| Gemini 4 Neon       |          9/14 |                 11/14 |                    2/5 |                      5/5 |
| Qwen4 Max           |         10/14 |                  9/14 |                    0/5 |                      4/5 |
| **All models**      |         57/84 |                 72/84 |                  19/30 |                    13/15 |

The first two columns use all 14 PRs. The final two are additional runs on the five multi-batch PRs. A dash means no trial. Partial reports never count as complete.

- **Response format.** On nine single-batch PRs, 44/54 object-mode reviews and 51/54 schema-mode reviews completed. The path list was empty. Across all 84 attempts per arm, the first failure was invalid output 16 times in object mode and zero times with schema and paths. The latter arm also had one timeout. Local validation remains necessary even when the gateway accepts the schema.
- **Path context.** With strict schemas and the same 8,192-token cap, 19/30 multi-batch reviews completed without a path list and 21/30 with one. This small difference does not establish fewer unsupported claims. The path list stays opt-in.
- **Output headroom.** We ran Qwen, Gemini and Sonnet with path context, a 16,384-token cap, a 260-second timeout and partial results enabled. On the four smaller multi-batch inputs, all 12 reviews completed, compared with 6/12 for the same inputs and models in the 8,192-token context arm. The higher budget and longer timeout changed together.
- **Timing.** The median of completed reviews was 13.72 seconds for object mode and 21.54 seconds for schema plus paths. These medians cover different subsets. The former arm reported usage on 136/136 calls and the latter on 136/137. A timeout with unknown usage makes the latter token total unavailable.

Run `node examples/evaluation/reliability/score.mjs` from the checkout to recompute completion, median latency, usage and probe scores from [sanitized observations](observations.jsonl). The four delivery groups use `object`, `context`, `schema` and `extended` respectively. The scorer checks case membership, coverage and counts. Diagnosis judgments were manual. The published rows omit patches, prompts, model prose and credentials.

### When only part of a report survives

On [Vitest #12041](https://github.com/vitest-dev/vitest/pull/12041) the engine planned five batches covering 41 of 42 changed files. At the higher limits Gemini completed all five. Qwen hit the output cap twice and kept 28 files. Sonnet hit it once and kept 35 files. Both partial reports warned about missing coverage and recorded the failed batches in the skipped-file list. A partial run can take longer than its per-attempt timeout because four workers share five batches.

## Protocol

We replayed the [14 frozen public inputs](../tokenease/cases.json) on the v0.5.0 engine and the [v0.6.0 review implementation](https://github.com/vuphongle/oss-pr-reviewer/commit/3334162b8620028923b1de3b2c6701ac3c3252c2). Both arms used the same input hashes, a 20-file batch limit, low minimum severity, no sampling overrides, zero retries, an 8,192-token cap and a 180-second per-attempt timeout. The baseline requested JSON object mode. The candidate requested strict JSON Schema and enabled the bounded path list on multi-batch reviews. These are opt-in configurations. The nine single-batch cases isolate the response mode. Five larger PRs change both settings.

The 309 reviews across all groups made 494 provider calls. During data collection the wallet decreased by $15.224, including a separate six-call CLI review of the release PR. This is a combined wallet measurement. We lack an individual charge record for the timed-out request.

One trial per model and input measures delivery. A full report requires every batch to return a normal stop and pass local JSON and schema validation. A failure can prevent the fifth request on the largest PR. Requests across arms overlapped and provider load, cache status and sampling varied. Timings include provider execution and local aggregation, excluding GitHub and rendering. Missing token counters remain unavailable. Do not use this sample as a model ranking.

## Regression probes

Four further public changes supply source patches and relevant tests. Each pair uses one verified public head and one **deliberately modified** patch. Mutations are local experiments. The released projects do not contain these injected defects at the recorded heads.

| PR                                                          | Mutation                                | Observed failure                                                     |
| ----------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------- |
| [#50](https://github.com/vuphongle/oss-pr-reviewer/pull/50) | Reverse the numeric severity comparison | A weaker duplicate displaced a stronger finding before filtering.    |
| [#60](https://github.com/vuphongle/oss-pr-reviewer/pull/60) | Invert the expected-head check          | The stale event produced a review instead of stopping.               |
| [#64](https://github.com/vuphongle/oss-pr-reviewer/pull/64) | Restore a truthiness guard for severity | An empty argument bypassed validation and broke the CLI test.        |
| [#67](https://github.com/vuphongle/oss-pr-reviewer/pull/67) | Gate warnings on retained severities    | The shortened report lost the warning for rejected serious findings. |

At each original head the [named test](probes.json) passed. We then changed only the indicated expression in an isolated copy and verified that the same test failed on the target behavior. For #64 we rebuilt before each compiled CLI test. The other checks used Vitest. Dependencies came from the v0.6.0 checkout.

Both original and mutated inputs were reviewed in two forms, first using only changed files under `src/` and separately using `src/` plus `tests/`. We kept titles and removed PR bodies. Each variant fit one batch. The PR title can reveal intent, particularly on #64. Supporting files such as `action.yml` were outside both views. Reports can therefore flag missing wiring that exists in the full PR. An alert on an original patch still requires verification.

### What changed when tests were visible

All 96 probe reviews completed. The six models each saw four original and four mutated changes in each view.

| Measure                                                | Source only | Source and tests |
| ------------------------------------------------------ | ----------: | ---------------: |
| Original reviews with at least one alert               |       23/24 |            13/24 |
| Retained findings in both original and mutated reviews |         125 |              102 |
| Findings categorized as tests                          |          41 |               29 |
| Rejected finding locations                             |           2 |                3 |
| Mutations diagnosed                                    |       18/24 |            18/24 |
| Mutations at the exact line                            |       13/24 |            11/24 |
| Strict precision against the four injected targets     |      13/125 |           11/102 |
| Strict recall                                          |       13/24 |            11/24 |

The most useful change was fewer requests for tests already present in the PR. For example, on #64 eight of the 12 source-only reviews requested an empty-string severity test in a tests-category finding. The [actual test](https://github.com/vuphongle/oss-pr-reviewer/blob/6587a4f96145bddefe8e4fefc213b98ecd9e877c/tests/e2e.mjs#L93-L96) was outside their input. Some recommendations also asked for different cases. Including tests produced fewer alerts on the controls, with no gain in diagnoses or exact locations.

A diagnosis requires a retained finding identifying the current mutation mechanism and impact. We read the findings and credited at most one per mutation. All six models diagnosed #60, #64 and #67 in both views. None directly diagnosed the present behavior on #50. One model described a conditional risk if the severity map ranked low below critical. The numeric mapping was outside the supplied patch. We kept that conditional observation separate from confirmed diagnoses.

An exact location also requires the changed source path, new side and the single modified line in the manifest. Nearby lines receive no credit. The strict precision denominator includes all retained findings, including controls and potentially valid unrelated issues. These deliberately narrow labels cannot establish the overall fraction of correct findings.

## Reproduce the inputs

From a built source checkout with GitHub CLI, use a new private directory. These commands read public patches and check all 16 input hashes without contacting a model.

```sh
study=examples/evaluation/reliability
inputs=$(mktemp -d)
node "$study/prepare.mjs" "$inputs"
node "$study/run.mjs" "$inputs"
```

To run a **paid** one-model replication of the probes, export `OSS_PR_REVIEWER_BASE_URL`, `OSS_PR_REVIEWER_API_KEY` and `OSS_PR_REVIEWER_MODEL` in a trusted shell. Use a compatible endpoint that accepts strict JSON Schema. The command below sends up to 16 requests in sequence with the candidate limits above. The original study ran multiple jobs concurrently. Run the same command again to resume missing reports under the same endpoint and model. Recorded failures stay in the sample. Use a fresh directory for a new trial. Keep local results private. They contain untrusted model content.

```sh
node "$study/run.mjs" "$inputs" --live
```

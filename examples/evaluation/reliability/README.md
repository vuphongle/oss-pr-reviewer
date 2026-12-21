# Review reliability on public pull requests

TokenEase provided evaluation credits. We used its OpenAI-compatible Chat Completions route. These observations describe the requested model IDs and gateway behavior on 21 December 2026. They do not establish native API behavior.

## Protocol

We replayed the [14 frozen public inputs](../tokenease/cases.json) on the v0.5.0 engine and the [v0.6.0 review implementation](https://github.com/vuphongle/oss-pr-reviewer/commit/3334162b8620028923b1de3b2c6701ac3c3252c2). Both arms used the same input hashes, a 20-file batch limit, low minimum severity, no sampling overrides, zero retries, an 8,192-token cap and a 180-second per-attempt timeout. The baseline requested JSON object mode. The candidate requested strict JSON Schema and enabled the bounded path list on multi-batch reviews. These are opt-in configurations. The nine single-batch cases isolate the response mode. Five larger PRs change both settings.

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

Both original and mutated inputs were reviewed in two forms, first using only changed files under `src/` and separately using `src/` plus `tests/`. We kept titles and removed PR bodies. Each variant fit one batch. The PR title can reveal intent, particularly on #64. Supporting files such as `action.yml` were outside both views. Reports can therefore flag missing wiring that exists in the full PR. An alert on an original patch is a review signal, not proof of a false positive.

## Reproduce the inputs

From a built source checkout with GitHub CLI, use a new private directory. These commands read public patches and check all 16 input hashes without contacting a model.

```sh
study=examples/evaluation/reliability
inputs=$(mktemp -d)
node "$study/prepare.mjs" "$inputs"
node "$study/run.mjs" "$inputs"
```

To run a **paid** one-model replication of the probes, export `OSS_PR_REVIEWER_BASE_URL`, `OSS_PR_REVIEWER_API_KEY` and `OSS_PR_REVIEWER_MODEL` in a trusted shell. Use a compatible endpoint that accepts strict JSON Schema. The command below sends up to 16 requests in sequence with the candidate limits above. The original study ran multiple jobs concurrently. Keep local results private. They contain untrusted model content.

```sh
node "$study/run.mjs" "$inputs" --live
```

# Six models on 14 public pull requests

**GPT-6.2 Sol completed all 14 reviews and located four of seven confirmed defects.** Qwen4 Max diagnosed one more defect, but its structured line reference missed the target. DeepSeek V4.1 Flash had the shortest median time among completed reviews. These results describe a single pass through TokenEase on 21 December 2026 with an 8,192-token output cap.

![Six-model test results. The table below gives the exact counts.](comparison.svg)

| Model               | Reports / 14 | Diagnosed / 7 | Located / 7 |  Median | Large and XL / 5 | Control alerts / completed |
| ------------------- | -----------: | ------------: | ----------: | ------: | ---------------: | -------------------------: |
| Claude Haiku 5.5    |            9 |             3 |           2 | 46.71 s |                2 |                        2/3 |
| Claude Sonnet 5.5   |            0 |             0 |           0 |       — |                0 |                          — |
| DeepSeek V4.1 Flash |           10 |             1 |           1 |  4.42 s |                1 |                        3/3 |
| GLM-5.3 Flash       |            1 |             0 |           0 | 98.73 s |                0 |                        0/1 |
| GPT-6.2 Sol         |           14 |             4 |           4 |  9.90 s |                5 |                        2/3 |
| Qwen4 Max           |           10 |             5 |           4 | 62.85 s |                1 |                        3/3 |

The [three controls](README.md#patch-size-and-coverage) cover specific behaviors. An alert means the review retained at least one finding. A dash indicates that no report completed for that measure.

## What failed and what it cost

Models delivered 44 of 84 reports. Each failed review below counts once by the first error the engine surfaced. Other batches in that review may have encountered different errors.

| Model               | Invalid response | Output limit | Timeout | Calls with usage / attempted | Estimated USD for calls with usage |
| ------------------- | ---------------: | -----------: | ------: | ---------------------------: | ---------------------------------: |
| Claude Haiku 5.5    |                2 |            0 |       3 |                        18/23 |                 $0.04992 (partial) |
| Claude Sonnet 5.5   |               12 |            2 |       0 |                        23/23 |                           $1.16956 |
| DeepSeek V4.1 Flash |                4 |            0 |       0 |                        22/23 |                 $0.00504 (partial) |
| GLM-5.3 Flash       |                1 |            0 |      12 |                         2/22 |                 $0.00101 (partial) |
| GPT-6.2 Sol         |                0 |            0 |       0 |                        23/23 |                           $0.14272 |
| Qwen4 Max           |                0 |            4 |       0 |                        22/22 |                           $0.61612 |

The wallet decreased by **$1.98436** during this run. Estimates for the 110 requests with usage matched that change to five decimal places. We have no individual charge records for the 26 requests without usage.

- **Qwen4 Max** completed all nine single-batch reviews, up from four in 27 trials on those PRs in the [earlier 4,096-token study](README.md). Four of five multi-batch reviews still hit the higher limit. The trial counts and timing differ, so this is an observation across runs.
- **Claude Sonnet 5.5** returned 17 normally finished responses whose assistant content failed JSON parsing. Five calls hit the output limit and one batch passed. None of its reviews passed the full pipeline. This result cannot establish how well it would diagnose defects with a different integration.
- **GLM-5.3 Flash** timed out on 12 reviews. Its only completed report covered an eight-line change. **DeepSeek** failed schema validation on four reviews, including one with a separate batch timeout.

## How to read the numbers

For each of 14 merged PRs, we asked each model for one review. A review completed only if **every batch** finished and the JSON passed the application schema. The median uses completed reviews. It excludes GitHub retrieval, report rendering and failed attempts. The models finished different subsets, so timing alone cannot identify the best choice.

Six PRs have seven [previously verified defects](README.md#how-we-checked-diagnoses). We checked each retained finding against the failure mechanism and impact. A located defect also needs the right file and an accepted line on the new side. A failed review contributes zero delivered diagnoses. Each target counts once per model. An unmatched finding may still be useful. Large and XL PRs measure completion, coverage and cost. They have no defect labels in this sample.

### Where the diagnoses differed

- **#27 and #30.** GPT-6.2 Sol and Qwen4 Max both located the concurrent error overwrite and the use of the webhook SHA in place of the reviewed SHA.
- **#23.** Four models located the schema that let individual findings use the aggregate-only severity `unknown`.
- **#4.** Three models located the nested configuration typo. Qwen4 Max and Claude Haiku 5.5 also diagnosed the non-file fallback. Their structured line fields cited line 74 instead of 70 or 71. The explanations mentioned line 70, but an inline integration would use the structured field.
- **#8 and #13.** No review delivered the summary size or stale comment targets. Separately, two reviews flagged a test fixture issue on #8. The [earlier study](README.md#what-the-reviews-found) reproduced the missing event number.

### A completed review can still miss context

On [Vitest #12041](https://github.com/vitest-dev/vitest/pull/12041), GPT-6.2 Sol returned a report across all five batches. One high-severity finding claimed that the runner never scheduled the examples defined in the PR. Its batch contained [the random source helper](https://github.com/vitest-dev/vitest/blob/791965e092a85bb400a0afc76ab1626da44d276e/packages/utils/src/random-source.ts#L224). The next batch contained [the suite registering examples](https://github.com/vitest-dev/vitest/blob/791965e092a85bb400a0afc76ab1626da44d276e/packages/vitest/src/runtime/runner/suite.ts#L399-L412), [the runner selecting them](https://github.com/vitest-dev/vitest/blob/791965e092a85bb400a0afc76ab1626da44d276e/packages/vitest/src/runtime/runner/run.ts#L809-L846) and [the attempt field](https://github.com/vitest-dev/vitest/blob/791965e092a85bb400a0afc76ab1626da44d276e/packages/vitest/src/runtime/runner/types.ts#L196). A maintainer can check claims about missing code against the full PR before acting on them.

### Conditions and limitations

TokenEase provided evaluation credits. We used the [same 14 snapshots](cases.json) and [v0.5.0 engine](https://github.com/vuphongle/oss-pr-reviewer/commit/b4d2dc09814b7bfdbbb721358a4bae14d92b2848) as the [two-model study](README.md). We reconstructed all 23 original batch requests and checked their recorded digests before changing `max_tokens` from 4,096 to 8,192. On the wire the six models received identical batch bodies after removing the model ID. A failed worker can stop the reviewer from scheduling the final batch on Vitest #12041.

All requests used the OpenAI-compatible Chat Completions adapter, standard model IDs, JSON object mode, low minimum severity, a 20-file batch limit, a 120-second per-call timeout, no retries and no sampling overrides. At most ten requests ran concurrently. These observations apply to this gateway route, model identifiers and configuration. They do not measure the native provider APIs. The CLI and Action defaults are unchanged.

One trial per case, reuse of previously studied patches and a single evaluator limit generalization. Eleven PRs come from this repository. These results are a snapshot, and a zero in the location column can reflect an integration failure. Inspect the completion counts first.

## Recompute offline

Run `node examples/evaluation/tokenease/score.mjs --six` from the repository root. The [84 sanitized review records](six-models.jsonl) contain the full gateway IDs, per-batch token counts and failure status, retained and rejected counts on completed reviews, and matched diagnosis locations. The script recomputes counts and cost estimates. It cannot verify the evaluator's judgments. The original [4,096-token study](README.md) uses a separate file and the same command without `--six`.

The [scorer](score.mjs) records the catalog rates per million tokens. We subtract cached reads and writes from total input before applying their respective rates, use the five-minute write rate for reported writes and count reasoning within output. Missing usage makes a model's full cost unavailable. The estimates include failed calls with reported usage. They are estimates for this sample and may reflect caching from earlier calls.

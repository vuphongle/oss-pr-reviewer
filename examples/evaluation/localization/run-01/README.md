# Does numbering a diff improve localization?

**Keep the original diff.** Both versions returned three correctly located diagnoses. The numbered version missed a defect on the trial where the baseline diagnosed it one line late. Its higher conditional line accuracy comes from a smaller denominator. There is no measured increase in valid findings.

## Historical failure analysis

We treated the [earlier study](../../history/run-01/README.md) as development evidence. Replaying its adjudications without changing the labels gives ten target diagnoses among fourteen retained claims, nine correct files, six exact locations, three verified novel defects and one unsupported claim. These counts pool two versions for error analysis only.

- Three misses were adjacent lines in the right file. The findings cited the next schema declaration on #23, the end of the previous call on #27 and the preceding URL parse on #30. Each line existed in the patch. Checking diff membership alone could not distinguish it from the faulty statement.
- The other miss on #23 cited a downstream risk calculation instead of the schema accepting the invalid severity. A line map cannot resolve a disagreement about cause and effect.
- Unified diffs advance old and new counters separately. Numeric overlap also makes a bare line ambiguous. The observations do not establish which internal counting error, if any, the model made. Moving a claim to the nearest changed line could give an unsupported location apparent credibility.

## Experiment

On 2026-12-20 UTC we used the compiled reviewer at `4a307c7` and [four new, independently labeled cases](../README.md). We froze the numbering function before collecting predictions. In the candidate only, a wrapper applied [numberPatch](anchors.mjs) to a copy of each provider input patch. It labels additions with new coordinates, deletions with old coordinates and context with both. Hunk headers reset the counters. Validation uses the original patch and never moves or edits returned findings. The wrapper is outside the distributed CLI and Action.

Both versions used 9Router `cx/gpt-6-luna`, OpenAI-compatible Chat Completions in JSON object mode, two independent repetitions per case, one batch per request and two concurrent requests. We used low minimum severity, 4,096 requested output tokens, no sampling overrides, a 120-second timeout and zero client retries. Baseline ran first. Removing the injected numbering reproduced each original request digest. Timing includes the review and gateway round trip, excluding input reconstruction. A separate adjudicator matched shuffled claims to the frozen targets without the version names. The binary unit target accepts identifying either affected branch. Reported usage is from the gateway. Billing was unavailable.

| Metric                                 |      Original |       Numbered |
| -------------------------------------- | ------------: | -------------: |
| Completed and files reviewed           |           8/8 |            8/8 |
| Strict TP / FP / FN                    |     3 / 4 / 1 |      3 / 4 / 1 |
| Strict precision / recall              |   42.9% / 75% |    42.9% / 75% |
| Diagnosis accuracy                     |           4/7 |            3/7 |
| Diagnosis recall                       |           4/4 |            3/4 |
| Correct file given diagnosis           |           4/4 |            3/3 |
| Exact location given diagnosis         |           3/4 |            3/3 |
| Verified novel / unsupported / invalid |     0 / 1 / 2 |      0 / 2 / 2 |
| Control runs with an alert             |           3/4 |            4/4 |
| Mean / median seconds                  | 19.20 / 16.79 |  19.96 / 17.55 |
| Input / output tokens                  | 8,604 / 9,448 | 9,824 / 10,134 |

No duplicate target matches or location rejections occurred. Each case contains only one file, so file accuracy cannot establish multi-file performance. Controls exposed a limitation of source-only evaluation. Three test requests lacked support because the Python PR already included those tests. Four claims conflicted with the JavaScript project's tested unit labels. A future study could compare including the relevant test diff with omitting it, on fresh cases and within existing repository exclusions. These two correlated pairs cannot justify additional context or a production prompt change.

## Reproduce the arithmetic

With dependencies installed, run the offline scorer from the checkout root.

```sh
cd examples/evaluation
node history/score.mjs localization localization/run-01/base.json localization/run-01/candidate.json
```

The records contain locations, adjudications and measurements. They omit raw generated reports. Scoring verifies the arithmetic and input identities. It cannot independently establish semantic judgments or guarantee repeatable model output.

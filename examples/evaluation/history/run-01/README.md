# First paired review study

## Method

On 2026-12-20 UTC we ran two trials per public PR per version on 9Router with `cx/gpt-6-luna` using the OpenAI-compatible Chat Completions adapter. The [protocol and labels](../README.md) were frozen before inference. Independent regression probes on historical revisions and fixes established six defects. Three other PRs served as controls for specific behaviors. All eight PRs came from this TypeScript project.

We completed the baseline at [e096848](https://github.com/vuphongle/oss-pr-reviewer/commit/e096848b482010d4a6316b7b5a4187423c265b0d) first. Only development predictions informed the change. We locked [18097f2](https://github.com/vuphongle/oss-pr-reviewer/commit/18097f22e6750b73b300bb48633421089b950584) before inspecting held-out predictions. The candidate asks for the trigger, faulty step, impact and causal line. It also removes explicit examples of categories to look for. This tests the combined wording.

Both versions ran the compiled `reviewPullRequest` with low minimum severity, a 20-file limit and one batch per PR. We used two concurrent requests, JSON object mode, `max_tokens=4096`, no sampling overrides, a 120-second timeout and no client retries. The timer includes local review processing, network and gateway time. It excludes GitHub retrieval and setup. Trials ran in separate windows, so latency can reflect service load.

## Reproduce the scores

From a checkout with dependencies installed, run the following offline.

```sh
cd examples/evaluation/history
for split in development held-out
do
  node score.mjs "$split" "run-01/base-$split.json" "run-01/candidate-$split.json"
done
```

Offline reconstruction matched the saved request digests for all 32 attempts. After removing the system message the request bodies matched across versions. We publish only sanitized locations, adjudicated target IDs, counts and timings. The raw predictions and patches are excluded. The commands reproduce the arithmetic. Future model responses can vary.

## Paired results

Each row includes only PR and repeat combinations that finished on both versions. A true positive requires the same failure mechanism and impact plus an accepted new-side location. A missed target with a mislocated diagnosis counts as both a false positive and a false negative.

| Split       | Version   | Pairs |  TP |  FP |  FN | Precision | Recall | Reviewed files | Mean / median seconds | Input / output tokens |
| ----------- | --------- | ----: | --: | --: | --: | --------: | -----: | -------------: | --------------------: | --------------------: |
| Development | Baseline  |     6 |   0 |   2 |   4 |        0% |     0% |          22/22 |         30.27 / 28.28 |       16,200 / 11,606 |
| Development | Candidate |     6 |   1 |   1 |   3 |       50% |    25% |          22/22 |         23.47 / 26.35 |        16,272 / 8,941 |
| Held-out    | Baseline  |     8 |   2 |   1 |   3 |     66.7% |    40% |          95/95 |         42.90 / 33.82 |       44,991 / 22,335 |
| Held-out    | Candidate |     8 |   2 |   3 |   3 |       40% |    40% |          95/95 |         66.82 / 75.65 |       45,087 / 35,039 |

Both versions completed 6/6 development and 9/10 held-out calls. Baseline #4 repeat 1 timed out after 120.005 seconds. Candidate #30 repeat 1 timed out after 120.003 seconds. The two unmatched successful calls remain in the individual scores. All completed calls had full file coverage, with 132/132 file observations on baseline and 133/133 on candidate. These counts include repeated PRs.

No control triggered an alert in six attempts per version. We observed no rejected locations or repeated matches to a target among retained findings. The records cannot measure duplicates removed before reporting. A line in the diff can still point to the wrong statement.

Billing and all-attempt usage remain unknown. No USD charge or rate was available. Paired token counts are the gateway's reported input and output fields. Seven successful responses reported more output tokens than the requested limit and ten had a total differing from the sum of those fields. Do not use these counts to infer actual charges.

## What changed

A separate adjudicator received the 14 retained findings under shuffled identifiers without version information. Ten described a labeled failure, four of those missed the required location. Three of the other four were independently verified defects outside the target set. One lacked evidence. We kept the labels and scoring rules fixed. Closed-set precision measures agreement with the targeted defects. It can penalize useful discoveries.

- **#8**. Neither version caught the step summary byte limit. The baseline speculated about credentials without a path into the report. It also flagged a missing field in a test event, citing line 40 instead of 45. Strict compilation reproduced the type error. [#61](https://github.com/vuphongle/oss-pr-reviewer/pull/61) extended type checking to the test suite and corrected 31 diagnostics in five files.
- **#27**. The candidate identified the concurrent error overwrite twice. Line 108 was accepted and line 107 closed the preceding call. The worker and shared state were already visible in the patch.
- **#4**. In the paired run the baseline found the unreadable policy and the candidate found the nested typo. The candidate also identified an empty severity argument that bypassed validation. Replaying the filter confirmed that even a critical finding disappeared. [#64](https://github.com/vuphongle/oss-pr-reviewer/pull/64) rejects that input before review.
- **#23**. Each version located the faulty severity schema once. The baseline also cited an adjacent declaration. The candidate cited the downstream risk calculation instead of an accepted location. Its example with an unknown threshold only applies to programmatic inputs. A separate finding about requiring an OpenAI key despite an injected provider reproduced on that historical revision. The current provider selection already avoids the eager key check.
- **#30**. Both missed the stale head defect in the paired run. In the unpaired baseline success the diagnosis was correct but pointed to line 14 instead of 15.

## Decision

[The candidate](https://github.com/vuphongle/oss-pr-reviewer/pull/62) stayed out of the default review path. Held-out recall was flat, strict precision fell and observed latency increased. Both additional held-out false positives were verified off-target defects. On all completed held-out runs the counts were 2 TP, 2 FP, 4 FN for baseline and 3 TP, 3 FP, 4 FN for candidate. Those denominators differ because the timeouts affected different PRs.

This small, single-project sample cannot establish general accuracy. The misses include an external platform limit, failure ordering and inaccurate line selection. No isolated evidence ties them to missing cross-file context. Keep the current data boundary. Use fresh held-out PRs before another change, and measure line targeting separately from diagnosis.

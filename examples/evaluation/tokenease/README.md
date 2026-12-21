# DeepSeek V4.1 Flash and Qwen4 Max on 14 public PRs

The [six-model follow-up](six-models.md) compares the same PRs at 8,192 output tokens. It includes GPT-6.2 Sol, Claude Haiku 5.5, Claude Sonnet 5.5 and GLM-5.3 Flash.

**The output budget dominated this comparison.** With a 4,096-token limit, DeepSeek produced 37 usable reviews out of 42 and Qwen produced four. Every one of the 134 requests returned HTTP 200. A client that counted only HTTP errors would have missed all 43 failed reviews.

## Completion and usage

| Measure                                  | DeepSeek V4.1 Flash |     Qwen4 Max |
| ---------------------------------------- | ------------------: | ------------: |
| Completed reviews                        |       37/42 (88.1%) |   4/42 (9.5%) |
| Small / medium / control                 |       9/9, 9/9, 9/9 | 1/9, 0/9, 3/9 |
| Large / XL                               |            8/9, 2/6 |      0/9, 0/6 |
| Median time for a completed review       |              5.43 s |       45.24 s |
| File observations in completed reviews   |             507/509 |         18/18 |
| Rejected finding locations               |                   2 |             0 |
| Control reviews with an alert            |                 8/9 |           2/3 |
| Attempted API requests                   |                  68 |            66 |
| Input tokens, including cached           |             454,174 |       463,134 |
| Cached input tokens                      |             133,660 |       312,832 |
| Output tokens, including reasoning       |              68,789 |       267,009 |
| Reported reasoning tokens                |                   0 |       258,596 |
| Estimated cost including failed attempts |            $0.01317 |      $1.00517 |

File counts include repeated reviews. Only four pairs completed on both models, three of them controls. Median times describe different mixes of PRs. The combined estimate of $1.01833 matched the wallet change to five decimal places.

**DeepSeek** returned parseable JSON on all calls. Six batch responses across five reviews failed the application schema. Five had a type mismatch in a finding's file field. One had an invalid risk level and findings type. JSON object mode alone does not enforce the reviewer's schema.

**Qwen** reached the output cap on 62 of 66 requests, failing 38 reviews. In 49 requests the gateway attributed the entire 4,096 tokens to reasoning. The model catalog reported `supports_reasoning: false`. This raises a practical question for API clients. Does that flag describe the ability to configure reasoning, and how should clients reserve room for the final JSON?

**Multi-batch impact.** On [Vitest #12041](https://github.com/vitest-dev/vitest/pull/12041), the reviewer planned five batches with four workers. A failure prevented the fifth request in one DeepSeek trial and all three Qwen trials. The four unsent requests explain the difference between 138 planned calls and 134 actual calls.

A separate check with a higher cap produced six usable Qwen reports on six single-batch PRs in the fully recorded repeat. [See the follow-up](#separate-qwen-check-at-8192-tokens) before interpreting the completion gap.

## What the reviews found

Only one of the 18 paired runs on labeled PRs yielded a report from both models. On that pair, Qwen identified the error overwrite at [line 110 of #27](https://github.com/vuphongle/oss-pr-reviewer/blob/b5520276bb3e65aa5cc660aa27aebcea26f1a9f7/src/review/reviewer.ts#L110). DeepSeek missed it. The small overlap prevents a reliable comparison of diagnosis quality.

| Across six labeled PRs                       | DeepSeek | Qwen |
| -------------------------------------------- | -------: | ---: |
| Completed reviews                            |    18/18 | 1/18 |
| Target occurrences in all attempts           |       21 |   21 |
| Diagnosed targets in completed reviews       |     6/21 |  1/1 |
| Strict matches in completed reviews          |     3/21 |  1/1 |
| Strict matches per retained finding          |     3/71 |  1/2 |
| Strict matches delivered across all attempts |     3/21 | 1/21 |

Seven target defects across three trials give 21 opportunities per model. Failures delivered no matches. The completed-only Qwen rates describe a single report. Strict matching measures agreement with a limited target set. Interpreting every unmatched finding as a hallucination would overstate the evidence.

- **#23**. DeepSeek diagnosed the schema accepting `unknown` finding severity in every trial. One report cited line 4 instead of 3 and incorrectly said the finding would pass filtering. Replaying the filter removed it. That report also identified a separate key requirement that we reproduced with an injected provider.
- **#4 and #30**. DeepSeek recognized the unreadable policy twice, once without a line. It identified the head mismatch once but cited the event parser. The file-level finding and the event parser citation earned no strict credit. No retained finding matched the nested configuration typo.
- **#8 and #13**. Neither model delivered a match for the summary byte limit or unguarded stale publication. DeepSeek did flag an unrelated fixture issue on #8. Strict compilation reproduced the missing event number at line 45.

### A large PR exposed a context gap

In the first DeepSeek review of [#41](https://github.com/vuphongle/oss-pr-reviewer/pull/41), one batch flagged the documented evaluation command as missing its implementation. The other flagged a broken link because it could not see the documentation. The first batch contained [the documentation](https://github.com/vuphongle/oss-pr-reviewer/blob/9cf5367a3a0c78b492d726255d3d1886f291c135/docs/evaluation.md). The second contained [the implementation](https://github.com/vuphongle/oss-pr-reviewer/blob/9cf5367a3a0c78b492d726255d3d1886f291c135/src/evaluation/evaluate.ts), CLI, package script, fixtures and tests. Both claims survived location validation. All 17 files had been reviewed, yet neither request contained the whole change. This suggests a future test of how to qualify claims about missing files across batches.

## Separate Qwen check at 8,192 tokens

After the main run, we doubled only the output cap on the six labeled PR inputs. We ran each once, then repeated the set because our recorder attempted to reuse existing filenames. Exclusive writes preserved all main records. The first check produced five verified Markdown reports (#27, #13, #8, #23 and #4). We have no report for #30 and cannot classify that outcome. We lost the first check's per-call telemetry. The table shows the second check only.

| PR  | Seconds | Output tokens | Reasoning tokens | Result    |
| --- | ------: | ------------: | ---------------: | --------- |
| 27  |   60.56 |          4745 |             3892 | completed |
| 13  |   71.06 |          5882 |             4438 | completed |
| 30  |   59.69 |          4580 |             3435 | completed |
| 8   |   62.96 |          4648 |             3624 | completed |
| 23  |   85.86 |          6152 |             4476 | completed |
| 4   |   95.84 |          7900 |             6014 | completed |

All six calls used more than 4,096 output tokens and completed within the original timeout. The second check cost approximately $0.108. It identified five of the seven targets, four at accepted locations (#27 line 110, #30 line 15, #23 line 3 and the nested typo on #4 line 11). It also identified the silent fallback for non-file responses on #4 but pointed to line 74 outside the accepted lines 70–71. This follow-up covered single-batch PRs only, with no matching DeepSeek rerun. The higher cap merits further testing on large changes. Neither check contributes to the 84 main reviews.

## What we tested

On 21 December 2026 we ran [oss-pr-reviewer v0.5.0](https://github.com/vuphongle/oss-pr-reviewer/commit/b4d2dc09814b7bfdbbb721358a4bae14d92b2848) against 14 merged public PRs. TokenEase provided evaluation credits. This is a small sample from four projects, with 11 PRs from this repository. Earlier pilot calls on #27 are excluded. Repeated calls measure variability on the same patches. They do not expand the number of independent cases.

We verified GitHub base and head revisions and file counts, then built one input per PR with the frozen title, an empty body and the full GitHub file list. The reviewer received no labels or subsequent fixes. Offline reconstruction matched all 23 planned batch digests. We used the compiled `reviewPullRequest` and `OpenAiCompatibleReviewProvider` with TokenEase's `/v1/chat/completions`, standard model IDs `deepseek/deepseek-v4.1-flash` and `qwen/qwen4-max`, JSON object mode, `max_tokens=4096`, no sampling overrides, no retries and a 120-second timeout per request. Minimum severity was low. We used the default repository configuration with a 20-file batch limit. We ran three trials per model per PR, alternating which model started first, with at most eight requests in flight. Timing covers the review engine and network round trip, excluding GitHub retrieval and report rendering. Concurrent traffic and cache hits can affect latency.

A completed review requires every batch to finish and pass schema validation. We checked both JSON and Markdown rendering for each completed review. An error in any batch fails the whole review. In-flight workers can still finish, and the engine can skip later batches. We include all attempted calls in usage totals. We exclude failed reviews from completed-report quality and median latency. A valid location only establishes membership in the supplied diff.

### Patch size and coverage

Changes count additions plus deletions across the whole PR. Large cases test completion, coverage and cost. We have no independent defect inventory for them. The two largest reviews could cover at most 39/40 and 41/42 files. GitHub omitted the lockfile patch on #1. The Vitest patch for `test/e2e/test/config/shrink.test.ts` exceeded the reviewer's 30,000-character file limit.

| Group           | Public PRs                                                                                                                                                                                                              | Changes           | Batches per review |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------ |
| Small           | [#27](https://github.com/vuphongle/oss-pr-reviewer/pull/27), [#13](https://github.com/vuphongle/oss-pr-reviewer/pull/13), [#30](https://github.com/vuphongle/oss-pr-reviewer/pull/30)                                   | 133, 145, 147     | 1, 1, 1            |
| Medium          | [#8](https://github.com/vuphongle/oss-pr-reviewer/pull/8), [#23](https://github.com/vuphongle/oss-pr-reviewer/pull/23), [#4](https://github.com/vuphongle/oss-pr-reviewer/pull/4)                                       | 269, 222, 314     | 1, 1, 1            |
| Large           | [#40](https://github.com/vuphongle/oss-pr-reviewer/pull/40), [#41](https://github.com/vuphongle/oss-pr-reviewer/pull/41), [#45](https://github.com/vuphongle/oss-pr-reviewer/pull/45)                                   | 866, 1,096, 1,679 | 2, 2, 3            |
| XL              | [#1](https://github.com/vuphongle/oss-pr-reviewer/pull/1), [Vitest #12041](https://github.com/vitest-dev/vitest/pull/12041)                                                                                             | 4,921, 3,428      | 2, 5               |
| Scoped controls | [pretty-bytes #61](https://github.com/sindresorhus/pretty-bytes/pull/61), [more-itertools #659](https://github.com/more-itertools/more-itertools/pull/659), [#29](https://github.com/vuphongle/oss-pr-reviewer/pull/29) | 31, 8, 117        | 1, 1, 1            |

### How we checked diagnoses

We replayed [historical regression probes](../history/README.md) on the original heads and fixes. They check concurrent error handling on #27, webhook versus reviewed head on #30, summary size on #8, finding severity on #23 and two repository policy failures on #4. On #13, a stub publisher counted a write even when the current head had advanced. [The later guard](https://github.com/vuphongle/oss-pr-reviewer/pull/30) skipped that write. The #13 target requires an explanation of stale publication without a head check, with new-side lines 13 or 14 of `src/action/comment.ts` accepted for a strict match.

For the two external controls we used both source and test patches in the original direction. Their tests specify binary bit and byte units and suppression of an empty trailing split. For #29, 31 tests passed at the original head, including truncated file lists. Controls only cover those behaviors. An alert on a control can still be useful.

We inspected retained findings against these targets, distinguishing correct diagnoses from correct locations. Each target counts at most once per review. On #23 the target is admission of an unknown finding severity. A correct diagnosis can still include an incorrect secondary claim about filtering. Other findings count against strict precision even if they identify issues outside the labels. These are judgments by one evaluator, without independent maintainer adjudication.

## Recompute offline

From the repository root run `node examples/evaluation/tokenease/score.mjs`. It requires no credentials. [Cases](cases.json) records snapshot digests using the [history input format](../history/prepare.mjs), plus SHA-256 digests of each serialized request after removing the model ID. [Runs](runs.jsonl) lists each attempt, its actual calls, token usage, retained and rejected counts for successful reviews and adjudicated target locations for the six labeled PRs. PR numbers uniquely identify cases within this set. Raw patches, prompts, reports, request IDs and credentials are excluded. The script recomputes the main results from 84 records. It cannot verify semantic judgments or guarantee identical future responses.

The main cost calculation uses the observed TokenEase catalog rates in USD per million tokens. DeepSeek input, cached input and output rates were 0.0198, 0.000396 and 0.0984. Qwen rates were 1.0395, 0.051975 and 3.1185. Cached input replaces regular input for those tokens. Output already includes reasoning. Estimates are separate from provider invoices.

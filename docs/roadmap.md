# Roadmap

[Issue #48](https://github.com/vuphongle/oss-pr-reviewer/issues/48) tracks implementation, acceptance checks, open risks and release evidence. The [v0.5.0 release](https://github.com/vuphongle/oss-pr-reviewer/releases/tag/v0.5.0) is pinned to `897d136`.

## Shipped in v0.5.0

- The CLI and Action use a shared [review contract](multi-provider-architecture.md). OpenAI remains the default. Compatible gateways require explicit selection. Native Anthropic Messages remains experimental pending live validation.
- The CLI supports [previews and incremental review](../README.md#review-files-changed-since-a-previous-review). Incremental reviews select files by commit comparison and retain their current PR patches. The Action defaults to the full eligible diff and supports [incremental summaries](github-actions.md#incremental-summaries) with a trusted baseline.
- [Offline evaluation](evaluation.md) reports file coverage and rejected finding counts separately from label matching. The [first paired review study](../examples/evaluation/history/run-01/README.md) uses frozen public PRs and verified regression probes.

## v0.6.0 priorities

1. Collect fresh multi-file PRs with independently verified regressions and clean controls. Include test failures and breaking changes. Keep previous studies as historical data.
2. Compare source-only patches with the relevant test changes within existing repository exclusions and budgets. Measure unsupported test requests, diagnosis, strict precision and recall, location accuracy, latency and usage separately. The [numbered diff study](../examples/evaluation/localization/run-01/README.md) found no gain in correct locations.
3. Verify direct OpenAI and Anthropic access with dedicated credentials and permitted public inputs. Keep Anthropic experimental pending live validation.
4. Assess automatic incremental selection only after establishing trusted review history and tracking unresolved findings outside selected files.

Before changing the review JSON contract, define an opt-in versioned format, keep the existing serializer available and test readers against both formats. Document migration before changing defaults.

Multi-model review, automatic benchmarking, external plugins and cross-provider fallback remain out of scope.

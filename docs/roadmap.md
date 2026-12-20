# Roadmap

[Issue #48](https://github.com/vuphongle/oss-pr-reviewer/issues/48) tracks implementation, acceptance checks, open risks and release evidence. The version in the checkout identifies the candidate. Use a reviewed commit when trying features that have not shipped in a tag.

## Available in the checkout

- The CLI and Action use a shared [review contract](multi-provider-architecture.md). OpenAI remains the default. Compatible gateways require explicit selection. Native Anthropic Messages remains experimental pending live validation.
- The CLI supports [previews and incremental review](../README.md#review-files-changed-since-a-previous-review). Incremental reviews select files by commit comparison and retain their current PR patches. The Action defaults to the full eligible diff and supports [incremental summaries](github-actions.md#incremental-summaries) with a trusted baseline.
- [Offline evaluation](evaluation.md) reports file coverage and rejected finding counts separately from label matching. The [first paired review study](../examples/evaluation/history/run-01/README.md) uses frozen public PRs and verified regression probes.

## Next milestones

1. Complete the [release checklist](../CONTRIBUTING.md#release-checklist) for the intended revision. Keep packaged CLI tests, hosted Action publication and live provider evidence separate.
2. Collect a fresh held-out set before the next prompt experiment. Include independently verified test failures, breaking changes and clean controls. Measure diagnosis and exact line selection separately before expanding context.
3. Evaluate automatic baseline selection only after establishing trusted review history and tracking unresolved findings outside the selected files.
4. Add a native adapter when a concrete integration needs a protocol feature the existing adapters cannot provide.

Before changing the review JSON contract, define an opt-in versioned format, keep the existing serializer available and test readers against both formats. Document migration before changing defaults.

Multi-model review, automatic benchmarking, external plugins and cross-provider fallback remain out of scope.

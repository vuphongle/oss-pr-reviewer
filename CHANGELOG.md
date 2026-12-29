# Changelog

## 0.7.0

- Optionally set `reasoning_effort` for OpenAI-compatible Chat Completions from the CLI, environment or GitHub Action. Existing requests keep the gateway default.
- Replayed [14 public PRs](examples/evaluation/reliability/reasoning.md) with per-batch validation and reasoning counts on three compatible model routes.

## 0.6.0

- Set output tokens, timeout and retries for each provider from the CLI, environment or GitHub Action. The defaults remain 4,096 tokens, 60 seconds per attempt and two retries.
- Request strict JSON Schema from a compatible gateway with `--response-format json-schema`. The reviewer still validates every response locally.
- Use `--metrics` for per-batch timings, attempts, error codes and reported token usage on stderr. Suppress Octokit's raw request logs, including expected 404s for missing policy files.
- Use `--batch-context` to include a bounded list of eligible paths in other batches. Findings still need evidence from their own batch.
- Use `--allow-partial` to keep completed batches after recoverable failures. Reports mark incomplete coverage and list skipped files. The Action restricts this mode to summaries. Existing JSON report keys and fail-fast defaults are preserved.
- Added [public PR comparisons and reproducible regression probes](examples/evaluation/reliability/README.md). Live checks used an OpenAI-compatible gateway. Direct OpenAI and experimental Anthropic coverage used fixtures.

## 0.5.0

[Released on GitHub](https://github.com/vuphongle/oss-pr-reviewer/releases/tag/v0.5.0) and [npm](https://www.npmjs.com/package/oss-pr-reviewer/v/0.5.0) on 2026-12-20 UTC from `897d136`. Live CLI verification used the OpenAI-compatible adapter. Native OpenAI and experimental Anthropic were tested with fixtures during this milestone.

The stable scope covers the CLI and composite Action with OpenAI and explicitly configured OpenAI-compatible Chat Completions endpoints. Full review and Markdown remain the defaults. See [upgrade checks](README.md#upgrading-from-040).

### Review and installation

- Flag high and critical findings with unsupported locations in the Markdown header. Original coordinates remain in JSON for manual review.
- Report diagnosis and file and line accuracy separately from strict evaluation scores. Track verified novel claims and unsupported reports independently.
- Added an offline paired scorer and [public PR evaluation records](examples/evaluation/history/run-01/README.md) with independent labels, measured coverage, failures and latency.
- Reject an explicitly empty CLI `--min-severity` before review. An empty shell variable could previously suppress every finding.
- Added opt-in incremental Action summaries using `review-scope: incremental` and a trusted `since-head` SHA. Full review remains the default.
- Added CLI `review --since-head` for opt-in partial reviews and previews of files changed since a prior reviewed head.
- Added CLI `review --dry-run` to preview coverage and batches without calling a review provider.
- Added per-case file coverage and rejected finding counts to offline evaluation. Existing scores and review reports are unchanged.
- Bundled the tested Octokit dependency tree so fresh CLI installs work with strict Node 20 engine checks. CI installs the same archive on Node 20 and 22.
- Apply repository ignores to both paths of a rename, stop on unreadable configuration and suppress raw GitHub API errors.
- Kept the highest severity among duplicate findings and preserved distinct diff sides. Markdown now states when no provider review ran.

### Runtime and providers

- Updated Vitest to 4.1.12 and refreshed the lockfile to address development dependency advisories.
- Updated the runtime validator to Zod 4.6.7 for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Programmatic consumers of exported schemas should use Zod 4.
- Added opt-in OpenAI-compatible Chat Completions support in the CLI and GitHub Action with separate credentials, configurable request fields, bounded retries and optional per-batch execution metadata. Provider redirects are rejected.
- Switched the CLI and Action default to `gpt-6-luna` from `gpt-4o-mini`. Only Luna requests set `reasoning_effort: "none"`. See the [Action upgrade instructions](docs/github-actions.md#enable-the-action) for pinned workflows.
- Added bounded batch concurrency and retries. A failed batch stops new work and the first observed error survives later failures.
- Check PR snapshots and finding locations, report incomplete file lists and enforce prompt budgets and repository settings.
- Bound Action summaries, preserve Action outputs and skip stale comment publication.
- Added an offline evaluation command and synthetic fixtures. See the [measurement guide](docs/evaluation.md).

### Experimental

- Added opt-in native Anthropic Messages support with a dedicated key and explicit model. Live API validation is pending. Provider errors never switch providers or output modes.

## 0.4.0

- Added opt-in GitHub Action PR comment output through `post-comment: true`; summary output remains the default.
- Added stable marker-based comment ownership with create-once and update-in-place behavior for repeated reviews.
- Added `comment-action`, `comment-id`, and `comment-url` Action outputs.
- Added least-privilege documentation for summary-only (`pull-requests: read`) and comment mode (`pull-requests: write`).
- Added deterministic comment-size limiting, priority-aware truncation, mention neutralization, fork guidance, and troubleshooting docs.

Comment mode does not use `pull_request_target`, execute reviewed code, delete old comments, or fail because findings are high or critical. Live GitHub/OpenAI PR comment smoke testing remains pending; validation uses deterministic mocks, synthetic events, static Action checks, and CI.

## 0.3.0

- Added an opt-in composite GitHub Action for `pull_request` events with `opened`, `synchronize`, and `reopened` actions.
- Added least-privilege, summary-only workflow guidance using `contents: read` and `pull-requests: read`.
- Added Action input validation, fork-secret limitation handling, secret redaction, and deterministic Action boundary tests.
- Added GitHub Actions usage documentation and a tagged-release workflow example.

The Action does not use `pull_request_target`, check out contributor code, post PR comments, or fail a job because a review contains high or critical findings. Live GitHub/OpenAI Action smoke testing remains pending; automated validation uses deterministic mocks, fixtures, and static workflow checks.

## 0.2.0

- Added optional trusted-base `.oss-pr-reviewer.yml` configuration with validated CLI precedence.
- Added repository custom review rules and validated glob-based ignored paths.
- Added explicit character-based context budgeting with reserved prompt/response space.
- Added changed, ignored, skipped, and batch counts to Markdown review statistics.
- Added configuration documentation and examples.

Live GitHub/OpenAI smoke testing remains pending; automated validation uses deterministic mocks and fixtures.

## 0.1.0

- Added a TypeScript CLI for reviewing GitHub pull requests by repository/PR or URL.
- Added GitHub pull request metadata and changed-file retrieval through Octokit.
- Added diff normalization, unsupported-file reporting, deterministic batching, finding validation, deduplication, severity filtering, and Markdown reports.
- Added an OpenAI review provider with structured JSON validation and prompt-injection-aware instructions.
- Added deterministic unit tests, npm quality scripts, and GitHub Actions CI.

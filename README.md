# oss-pr-reviewer

Review a GitHub pull request and save an advisory Markdown or JSON report. The CLI fetches PR metadata and patches, applies trusted base-commit rules and ignores, batches reviewable text, and validates and filters model findings. Maintainers decide what to fix or merge.

[Install](#install-v070) · [Run a review](#run-a-review) · [Compare six models](#model-comparison) · [Sample report](examples/sample-review.md)

## Install v0.7.0

The [GitHub release](https://github.com/vuphongle/oss-pr-reviewer/releases/tag/v0.7.0) supports OpenAI by default and explicitly configured OpenAI-compatible endpoints. Live verification used a compatible gateway. The native OpenAI adapter was tested with fixtures only in this release cycle. Native Anthropic Messages is **experimental** and has not been verified against the live API.

Use Node.js 20 or newer. To install from the [npm registry](https://www.npmjs.com/package/oss-pr-reviewer), first check that it lists this version.

```bash
npm view oss-pr-reviewer@0.7.0 version && npm install --save-exact oss-pr-reviewer@0.7.0
```

### Verify the GitHub archive

Install the release archive in a clean directory on macOS or Linux with GitHub CLI installed.

```bash
gh release download v0.7.0 --repo vuphongle/oss-pr-reviewer --pattern '*.tgz' --pattern SHA256SUMS
shasum -a 256 -c SHA256SUMS
npm install --ignore-scripts --engine-strict ./oss-pr-reviewer-0.7.0.tgz
./node_modules/.bin/oss-pr-reviewer --version
./node_modules/.bin/oss-pr-reviewer review --help
```

Use `./node_modules/.bin/oss-pr-reviewer` in place of `node dist/cli/index.js` in the checkout examples below.

## Install from a checkout

For the checkout toolchain, use Node.js 20.19+ on the 20.x line or 22.13+ on the 22.x line, with npm.

```bash
git clone --branch v0.7.0 https://github.com/vuphongle/oss-pr-reviewer.git
cd oss-pr-reviewer
npm ci
npm run build
node dist/cli/index.js --version
node dist/cli/index.js review --help
```

To verify an install outside the checkout, run these commands from the built checkout. They create a local archive and install it in a temporary directory.

```bash
package_dir="$(mktemp -d)"
npm pack --ignore-scripts --pack-destination "$package_dir"
npm install --prefix "$package_dir" --engine-strict --ignore-scripts "$package_dir"/oss-pr-reviewer-*.tgz
"$package_dir/node_modules/.bin/oss-pr-reviewer" --version
```

## Run a review

Run the CLI from a trusted directory. It loads local `.env` settings and the OpenAI SDK honors `OPENAI_BASE_URL`. Check endpoint settings before supplying credentials. Never run a credentialed review from an untrusted PR checkout.

Replace the example repository and PR number. Supply `OPENAI_API_KEY` for the default provider and `GITHUB_TOKEN` where repository access requires it. You can use environment variables or copy the checkout's [.env.example](.env.example) to a private `.env` in the working directory. Keep credentials out of source control. Development tests and the offline scorer require no credentials.

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 --output review.md
node dist/cli/index.js review --url https://github.com/owner/repository/pull/123
node dist/cli/index.js review --repo owner/repository --pr 123 --min-severity high
node dist/cli/index.js review --repo owner/repository --pr 123 --output-format json --output review.json
```

The default OpenAI adapter in the CLI and Action uses `gpt-6-luna`. Use `--model` or the Action's `model` input to override it. Confirm model access with your provider. See [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations) when migrating older workflows.

### Large reviews and provider limits

For a compatible endpoint that supports strict JSON Schema, try the following settings after configuring the [gateway profile](docs/configuration.md#provider-settings). Each batch gets one attempt. The example keeps the report and timing data separate.

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 \
  --provider openai-compatible --response-format json-schema \
  --max-completion-tokens 8192 --timeout-ms 180000 --max-retries 0 \
  --batch-context --metrics --output review.md 2>review.log
```

`--batch-context` adds a short list of eligible paths from other batches. Review still stops on failure by default. Use `--allow-partial` to retain successful batches after [recoverable failures](docs/runtime-reliability.md#partial-reviews). Check the warning and skipped files before relying on an incomplete report. An output cap applies to each request. Larger limits and additional attempts can increase cost.

If reasoning consumes the output budget, check `usage.reasoningTokens` in the metrics. For compatible routes, compare the default with a [supported reasoning level](docs/configuration.md#provider-settings) on the same PR before changing a workflow. Setting `--reasoning-effort low` can enable reasoning on a route that skips it by default.

### Model comparison

The [v0.7.0 replay](examples/evaluation/reliability/reasoning.md) compares default and explicit reasoning settings for DeepSeek and Qwen and checks Sonnet JSON output on the same 14 PRs.

#### v0.6.0 delivery on 14 public PRs

Six models reviewed each PR through TokenEase at an 8,192-token cap. The v0.6.0 configuration requested strict JSON Schema and added a bounded list of eligible paths on multi-batch reviews.

| Outcome          | JSON object | Schema and path context |
| ---------------- | ----------: | ----------------------: |
| Complete reports |       57/84 |               **72/84** |
| Invalid response |          16 |                       0 |
| Output limit     |          11 |                      11 |
| Timeout          |           0 |                       1 |

A complete report can miss a defect. In [96 separate regression probes](examples/evaluation/reliability/README.md), including tests reduced alerts on the original changes from 23/24 to 13/24. Both views diagnosed 18/24 deliberately introduced regressions. [Compare individual models and reproduce the scores](examples/evaluation/reliability/README.md#how-often-did-the-reviewer-deliver-a-complete-report). TokenEase supplied the credits.

#### Earlier six-model benchmark

In the v0.5.0 study we ran six models through the OpenAI-compatible adapter on TokenEase, once each on the same 14 public PRs. GPT-6.2 Sol completed all 14 reviews. Both GPT-6.2 Sol and Qwen4 Max located four of seven confirmed defects at an accepted line.

[![Completed reviews, correctly located defects and median review times for six models. Open the data table for exact values.](examples/evaluation/tokenease/comparison.svg)](examples/evaluation/tokenease/six-models.md)

The sample includes PRs from 8 to 4,921 changed lines. A completed report can still contain incorrect findings. The [results and costs](examples/evaluation/tokenease/six-models.md) include a five-batch example, failure reasons and an offline scoring command. TokenEase provided the evaluation credits.

### Upgrading from 0.4.0

- Existing `review --url` and `review --repo ... --pr ...` commands still default to a full Markdown review. The default OpenAI model changed from `gpt-4o-mini`. Omit `--min-severity` to use the repository setting. An empty argument now fails validation.
- Keep `version: 1` in [repository configuration](docs/configuration.md). Check for unknown nested keys and oversized rules. Run `--dry-run` to validate the base configuration and preview coverage. The default limit is 20 batches. Only the CLI can raise it with `--max-batches`.
- Existing [Action workflows](docs/github-actions.md#enable-the-action) keep their input and output names. Summary-only mode remains the default.

### Preview a review

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 --dry-run
node dist/cli/index.js review --repo owner/repository --pr 123 --dry-run --output-format json --output plan.json
```

`--dry-run` reads the PR and trusted base configuration from GitHub. It skips provider setup and requires no model or provider key. The preview shows the base and head commits, file list completeness, selected paths by batch, skipped files and reasons. It enforces the same `--max-batches` limit as a review. JSON previews omit patches and PR descriptions but still include file paths.

A preview does not validate provider access or reserve the head commit. A later review reads GitHub again.

### Review files changed since a previous review

Use the full 40-character head SHA from your last review of this PR. The CLI stores no review history.

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 --since-head "$PREVIOUS_HEAD" --dry-run
node dist/cli/index.js review --repo owner/repository --pr 123 --since-head "$PREVIOUS_HEAD"
```

The CLI checks the baseline is an ancestor of the captured head. It selects current PR files whose paths occur in the [GitHub comparison](https://docs.github.com/en/rest/commits/commits#compare-two-commits), including rename paths. Exclusions apply on both sides of each rename. Each selected file uses its **full current PR patch**, subject to normal budgets. An unchanged head triggers no model requests.

The preview and report summary label this partial scope. Counts refer to the whole PR file list. Regular JSON reports still contain the original PR data, including skipped patches. GitHub can confirm ancestry but cannot confirm that you reviewed a commit. Run a full review after base or policy changes, or when cross-file effects matter.

The CLI stops on unverifiable ancestry, incomplete PR lists or missing comparison data. It also stops at 300 comparison files because GitHub may have truncated the list. To request a full review explicitly, omit `--since-head`.

### OpenAI-compatible gateway

Set `OSS_PR_REVIEWER_API_KEY` to the gateway's dedicated secret. Supply the API root and model explicitly.

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 \
  --provider openai-compatible --base-url https://gateway.example.com/v1 \
  --model your-model-id
```

See [local inference and provider settings](docs/configuration.md#provider-settings), [architecture](docs/multi-provider-architecture.md), [adding an adapter](docs/provider-development-guide.md) and [roadmap](docs/roadmap.md). The reviewer never switches providers on failure. Check the gateway's own routing policy before sending patches.

### Anthropic Messages

**Experimental in 0.7.0.** The native adapter has fixture coverage only. Live verification is pending. Set `ANTHROPIC_API_KEY` in the environment and choose a model ID available to your account.

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 \
  --provider anthropic --model your-model-id
```

See [native Messages configuration](docs/configuration.md#anthropic-messages) for structured outputs, credential isolation and supported response modes.

### Reading a report

A finding looks like this **synthetic example**, not a confirmed vulnerability:

```markdown
### HIGH - Security

**Missing authorization check**

File: `src/api/user.ts`
Line: 84

The changed handler returns user data without checking ownership.

**Recommendation**

Validate the caller's permission before returning the data.
```

See the [sample report](examples/sample-review.md) and [report interpretation](docs/review-format.md). Finding severity does not change the exit code; configuration, API, validation, or filesystem failures do.

Important limits:

- The model sees supplied metadata, repository guidance, and patches, rather than the full repository. The CLI does not clone code or run tests.
- Ignored, binary, patchless, oversized, or unavailable files reduce coverage. GitHub file-list truncation is reported as incomplete.
- Default batches allow 8 files, 30,000 characters per patch, and **40,000 usable diff characters** after reserves. Budgets approximate characters, not tokens.
- Empty findings and `riskLevel: unknown` do not establish correctness or prove that no review ran.
- JSON currently includes raw PR body and patches and has no `schemaVersion`; inspect it before sharing.
- Compatible gateways vary by model and protocol support. Local automated checks do not establish hosted compatibility or model quality.

The optional [GitHub Action](docs/github-actions.md) uses `pull_request` events, produces a bounded job summary, and can publish an owned comment with explicit write permission. Summary and comments can both be shortened; the full local report is not uploaded as an artifact. Fork PRs normally cannot access repository secrets.

More detail: [configuration and defaults](docs/configuration.md), [architecture](docs/architecture.md), [security](SECURITY.md), [troubleshooting](docs/troubleshooting.md), [offline evaluation and measurement](docs/evaluation.md), and [contributing and release checklist](CONTRIBUTING.md).

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run evaluate -- examples/evaluation/synthetic-manifest.json
```

The final command scores hand-written synthetic reports to demonstrate the scorer; it makes no model-quality claim. Licensed under [MIT](LICENSE).

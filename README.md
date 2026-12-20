# oss-pr-reviewer

Review one GitHub pull request with OpenAI, an OpenAI-compatible endpoint or Anthropic and save an advisory Markdown or JSON report. The CLI fetches PR metadata and patches, applies trusted base-commit rules and ignores, batches reviewable text, and validates and filters model findings. Maintainers decide what to fix or merge.

Requires Node.js 20 or newer. The checkout is version 0.5.0; this repository has not published the package to npm. Use the built CLI from a checkout:

```bash
git clone https://github.com/vuphongle/oss-pr-reviewer.git
cd oss-pr-reviewer
npm ci
npm run build
export OPENAI_API_KEY=your-key
export GITHUB_TOKEN=your-token
node dist/cli/index.js review --repo owner/repository --pr 123 --output review.md
```

`OPENAI_API_KEY` is required for the default OpenAI adapter. GitHub authentication is recommended for public PRs and required where repository access demands it. Keep credentials out of source control. Development tests and the offline scorer require no credentials.

```bash
node dist/cli/index.js review --url https://github.com/owner/repository/pull/123
node dist/cli/index.js review --repo owner/repository --pr 123 --min-severity high
node dist/cli/index.js review --repo owner/repository --pr 123 --output-format json --output review.json
node dist/cli/index.js review --help
```

The default OpenAI adapter in the CLI and Action uses `gpt-6-luna`. Use `--model` or the Action's `model` input to override it. OpenAI [retires `gpt-4o-mini` on January 14, 2027](https://developers.openai.com/api/docs/deprecations). For workflows pinned to `v0.4.0`, follow the [Action upgrade instructions](docs/github-actions.md#enable-the-action).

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

Set `ANTHROPIC_API_KEY` in the environment and choose a model ID available to your account.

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

# GitHub Actions

The current `oss-pr-reviewer` checkout includes an opt-in composite GitHub Action for advisory pull request reviews. It reuses the existing CLI and review engine, then appends the generated Markdown report to the workflow job summary through `GITHUB_STEP_SUMMARY`. Comment publishing is separately opt-in.

## Enable the Action

Add a workflow such as [examples/github-actions/basic.yml](../examples/github-actions/basic.yml):

```yaml
name: AI PR Review

on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  pull-requests: read

jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: vuphongle/oss-pr-reviewer@0eb1a6c8a1c0907de41cd658aa47e3898c14aa96 # v0.7.0
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          openai-api-key: ${{ secrets.OPENAI_API_KEY }}
```

The examples pin the [v0.7.0 Action implementation](https://github.com/vuphongle/oss-pr-reviewer/commit/0eb1a6c8a1c0907de41cd658aa47e3898c14aa96). The hosted summary check uses a local model fixture. Live CLI verification used an OpenAI-compatible gateway. Direct OpenAI API verification was outside the tested coverage for this release. Existing workflows keep the `github-token`, `openai-api-key`, `model`, `min-severity` and `post-comment` inputs. The `comment-action`, `comment-id` and `comment-url` outputs remain available. If you use `@v0.4.0`, update the `uses` reference and remove any explicit `model: gpt-4o-mini` to adopt the new default. Changing only the model on that tag leaves Luna's reasoning enabled, which conflicts with `temperature: 0`.

The examples use a per-repository, per-pull-request concurrency group with `cancel-in-progress: true`, so a newer push cancels an older queued or running review where GitHub can cancel it. The publisher also re-reads the current PR head immediately before creating or updating a comment and skips publication when the reviewed head SHA is stale. This is best-effort protection: GitHub's comment-create API has no compare-and-swap or idempotency key, so already-running concurrent creations cannot receive a strict duplicate guarantee.

## Choose an Output Mode

Summary-only mode is the default and needs only read permissions:

```yaml
permissions:
  contents: read
  pull-requests: read
```

It never writes to the pull request. To opt in to an update-in-place pull request comment, use [examples/github-actions/comment.yml](../examples/github-actions/comment.yml):

```yaml
permissions:
  contents: read
  pull-requests: write

steps:
  - uses: vuphongle/oss-pr-reviewer@0eb1a6c8a1c0907de41cd658aa47e3898c14aa96 # v0.7.0
    with:
      github-token: ${{ secrets.GITHUB_TOKEN }}
      openai-api-key: ${{ secrets.OPENAI_API_KEY }}
      post-comment: true
```

`post-comment` accepts only `true` or `false` and defaults to `false`. Comment mode creates one tool-owned comment on the first run and updates it on later `synchronize` runs. It uses the invisible marker `<!-- oss-pr-reviewer -->`, only targets expected bot-authored comments, includes the reviewed head SHA in the report, skips stale publications, and does not delete older duplicates.

## Inputs

| Input                   | Required                | Default                    | Purpose                                                                                             |
| ----------------------- | ----------------------- | -------------------------- | --------------------------------------------------------------------------------------------------- |
| `github-token`          | yes                     | none                       | Token used to read PR metadata, patches, and trusted base-branch configuration.                     |
| `provider`              | no                      | `openai`                   | Choose `openai`, `openai-compatible` or `anthropic`.                                                |
| `anthropic-api-key`     | Anthropic               | none                       | Dedicated Anthropic secret.                                                                         |
| `openai-api-key`        | OpenAI                  | none                       | Existing OpenAI secret.                                                                             |
| `api-key`               | compatible bearer       | none                       | Dedicated gateway secret.                                                                           |
| `model`                 | compatible or Anthropic | OpenAI adapter default     | Provider model ID.                                                                                  |
| `base-url`              | compatible              | none                       | API root including its version prefix.                                                              |
| `auth-mode`             | no                      | `bearer`                   | Explicit `none` disables auth for trusted compatible endpoints.                                     |
| `response-format`       | no                      | provider default           | Compatible uses `json-object`, Anthropic uses `json-schema`. Both allow `json-schema` and `prompt`. |
| `token-parameter`       | no                      | `max_tokens`               | Compatible endpoints can use `max_completion_tokens`.                                               |
| `reasoning-effort`      | no                      | omitted                    | [Compatible levels](configuration.md#provider-settings). Added in v0.7.0.                           |
| `temperature`           | no                      | `omit`                     | Compatible endpoints can set `'0'`.                                                                 |
| `max-completion-tokens` | no                      | `4096`                     | Positive output token cap per request.                                                              |
| `timeout-ms`            | no                      | `60000`                    | Timeout per attempt in milliseconds.                                                                |
| `max-retries`           | no                      | `2`                        | Additional attempts for temporary failures, 0 to 10.                                                |
| `metrics`               | no                      | `false`                    | Write per-batch JSON metrics to stderr.                                                             |
| `batch-context`         | no                      | `false`                    | Include eligible path names from other batches within budget.                                       |
| `allow-partial`         | no                      | `false`                    | Keep successful batches after recoverable failures. Summary only.                                   |
| `review-scope`          | no                      | `full`                     | Choose `full` or `incremental`. Incremental runs are summary-only.                                  |
| `since-head`            | incremental only        | none                       | Previously reviewed 40-character PR head SHA. Omit for a full review.                               |
| `min-severity`          | no                      | repository config or `low` | Finding threshold. CLI/Action input overrides repository configuration.                             |
| `post-comment`          | no                      | `false`                    | Create or update the owned PR comment. Requires `pull-requests: write`.                             |

With `allow-partial: 'true'`, a [partially successful review](runtime-reliability.md#partial-reviews) produces a warning in the job summary and exits successfully. This option requires `post-comment: 'false'`. All batches failing still fails the step.

The Action is advisory by default. A high or critical finding does not fail the job; configuration, API, or runtime failures do. If explicitly enabled comment publishing fails, the Action reports the error and exits non-zero after writing the bounded job summary and the full local report.

### Incremental summaries

Use the pinned revision above or a later reviewed revision that includes `review-scope` and `since-head`. Check `action.yml` before use because an older Action may ignore unknown inputs and review the entire eligible diff.

Use a trusted prior step that supplies the SHA of a successful review of this PR. Add these inputs to the summary step's `with` block and leave `post-comment` disabled.

```yaml
review-scope: incremental
since-head: ${{ steps.baseline.outputs.reviewed-head }}
```

The example assumes your workflow defines `baseline`. The Action stores no state and cannot verify whether a prior review succeeded. Never take the baseline from PR content. The webhook's `before` value alone does not prove a prior review completed. Use a full review for the first run, if the trusted base, policy or provider changed, or when a previous review left gaps.

The fetched head must match the event. The [CLI comparison checks](../README.md#review-files-changed-since-a-previous-review) apply, including ancestry and complete file lists. A missing or invalid baseline in incremental mode stops the job. Each selected file uses its full current PR patch. Unchanged heads make no provider requests. The summary labels the partial scope and lists skipped files. Earlier findings outside this selection may still be open. Incremental mode rejects comment publication to preserve the full-review comment.

### Compatible gateway example

Use the pinned revision above or a later trusted revision with the compatible adapter. Replace the review step's `with` block with

```yaml
with:
  github-token: ${{ secrets.GITHUB_TOKEN }}
  provider: openai-compatible
  api-key: ${{ secrets.REVIEW_GATEWAY_KEY }}
  base-url: ${{ vars.REVIEW_GATEWAY_URL }}
  model: ${{ vars.REVIEW_MODEL }}
```

Use trusted workflow configuration for the URL and model. The Action does not inherit the CLI provider profile. The Action accepts `auth-mode: none` only when the event confirms both repositories match the PR repository. Fork events require the selected provider secret. See [provider settings](configuration.md#provider-settings) for transport limits.

### Anthropic example

**Experimental in 0.7.0.** Live Anthropic verification is pending. Use the pinned revision above. Set `REVIEW_MODEL` to an accessible model ID and replace the review step's `with` block with

```yaml
with:
  github-token: ${{ secrets.GITHUB_TOKEN }}
  provider: anthropic
  anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
  model: ${{ vars.REVIEW_MODEL }}
```

## Permissions and Secrets

Use the narrow permissions shown above:

```yaml
permissions:
  contents: read
  pull-requests: read
```

Store the chosen provider key as a repository or organization secret. Pass only that key to the Action. The Action redacts known credential values from errors, but reports can contain untrusted code-derived text; inspect them before sharing. Summary-only mode does not request write permissions; comment mode requires only `pull-requests: write` in addition to `contents: read`.

The Action does not use `pull_request_target`. It runs the trusted Action checkout and does not check out or execute the reviewed contributor branch.

## Fork Pull Requests

GitHub normally withholds repository secrets from workflows triggered by `pull_request` events from forks. That means `OPENAI_API_KEY` is unavailable for an untrusted fork workflow in the normal setup. Do not expose the key by switching casually to `pull_request_target` or by executing fork code.

Maintainers can review fork changes using a separate, explicitly approved workflow design, but that is outside this release. The Action does not bypass GitHub's secret protections.

## Repository Configuration

The existing `.oss-pr-reviewer.yml` is loaded from the pull request base commit. Repository rules, ignored paths, and context budgets continue to use v0.2 trust boundaries. The PR branch cannot silently activate a different policy for its own review.

## Output and Limitations

The Action writes the complete report to its runner-temp report path and appends a deterministic summary capped at 900 KiB (UTF-8 bytes) to `GITHUB_STEP_SUMMARY`. When the cap is reached, the summary preserves the report header and prioritizes critical/high findings before lower-severity findings and supporting sections, then adds an explicit truncation notice. Comment mode reuses the report, applies a separate 60,000-character safety limit, preserves higher-priority findings when shortening, and neutralizes mention-like text. The Action does not upload the full report as an artifact or create annotations. Live GitHub/OpenAI credentials are not needed for repository tests, but a real Action run requires valid secrets and network access.

## Troubleshooting

- **Permission denied:** add `pull-requests: write` only when `post-comment: true`; keep `pull-requests: read` for summary-only mode.
- **Fork pull request:** GitHub normally withholds repository secrets from `pull_request` workflows triggered by forks. Do not switch to `pull_request_target` as a workaround.
- **Comment not created:** check that `post-comment` is exactly `true`, the token is available, and the workflow runs in the repository context with the documented permission.
- **Shortened comment:** the comment and job summary have separate limits. The summary can also be truncated at 900 KiB; the full report exists only at the runner-temp report path and is not uploaded as an artifact.

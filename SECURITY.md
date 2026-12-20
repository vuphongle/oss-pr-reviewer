# Security Policy

## Reporting a vulnerability

Please do not post API keys, access tokens, private pull request contents, or an exploit in a public issue. If GitHub private vulnerability reporting is enabled for this repository, use the repository's **Security** tab to create a private report. Otherwise, open a minimal issue asking maintainers for a private reporting channel without including sensitive details.

Include the affected version or commit, reproduction steps, impact, relevant logs with secrets removed, and a proposed mitigation if available.

## Supported versions

Only the latest release line is actively supported. Security fixes may be backported at maintainer discretion.

## Security boundaries

- Store `GITHUB_TOKEN` and `OPENAI_API_KEY` outside source control; `.env` is ignored.
- Pull request titles, descriptions, filenames, documentation, and patches are untrusted data and are explicitly separated from review instructions.
- The CLI never executes changed code or arbitrary shell commands from a pull request.
- The reusable Action is intended for the `pull_request` event with least-privilege `contents: read` and `pull-requests: read` permissions. It does not use `pull_request_target`, which has a different trust model and can expose secrets to untrusted workflow context.
- GitHub does not expose repository secrets to workflows triggered by pull requests from forks. Fork reviews therefore need an explicit maintainer-approved credential strategy; the Action does not bypass this restriction.
- The Action runs the trusted Action checkout only. It does not check out or execute the contributor's pull request. It writes the full Markdown report locally on the runner and appends a summary capped at 900 KiB to `GITHUB_STEP_SUMMARY`. That summary can be truncated; the Action does not upload the full report as an artifact. Optional comment mode has its own output limit and requires explicit workflow input and `pull-requests: write`.
- Comment updates require the stable `<!-- oss-pr-reviewer -->` marker and an expected bot author. Unrelated user comments are not modified, older duplicate tool comments are not deleted, and comment bodies are bounded and mention-neutralized before publishing.
- Reports may contain code-derived text. JSON currently serializes the raw PR body and fetched file patches, including content excluded from AI input, without a `schemaVersion`. Review output before sharing it outside the intended maintainer context; ignore rules do not redact saved JSON.
- Provider and GitHub errors are normalized without intentionally printing credentials.

## Provider destinations

The chosen endpoint receives PR metadata, rendered guidance and patches. Configure it only through trusted operator inputs. Use a dedicated `OSS_PR_REVIEWER_API_KEY` or Action `api-key` for compatible endpoints. The compatible adapter ignores OpenAI SDK credentials and headers. The legacy OpenAI adapter still honors SDK environment settings such as `OPENAI_BASE_URL`. Review those settings before using a new runner.

The reviewer rejects redirects and never falls back across providers or models. A gateway can still route requests internally. Pin the backend and disable fallback in the gateway when required. Keep unauthenticated services isolated. The Action allows unauthenticated reviews only for verified same-repository events.

The native Anthropic adapter sends the same rendered review data to the Anthropic Messages API using only `ANTHROPIC_API_KEY` or the Action's `anthropic-api-key`. It has no custom destination, credential fallback or unauthenticated mode.

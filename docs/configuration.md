# Repository configuration

The optional root `.oss-pr-reviewer.yml` is loaded from the PR's **base commit**, including in the Action. A PR cannot activate its own changed review policy. See the [example](../examples/oss-pr-reviewer.yml).

```yaml
version: 1
review:
  minSeverity: medium
rules:
  - id: require-tests
    description: Changes under src/ should normally include corresponding tests.
ignore:
  paths:
    - docs/**
    - '**/*.generated.ts'
context:
  maxFilesPerBatch: 8
```

CLI options override repository settings, which override defaults. With no file, minimum severity is `low`, rules and ignore patterns are empty, and the context defaults below apply. `version` must be `1`. Minimum severity accepts `low`, `medium`, `high`, or `critical`.

## Context defaults and valid ranges

All values are integers measured in characters, except file count. Ranges are inclusive.

| Setting                      | Default | Valid range |
| ---------------------------- | ------: | ----------: |
| `maxFilesPerBatch`           |       8 |       1–100 |
| `maxDiffCharacters`          |  60,000 |   1–500,000 |
| `maxFileCharacters`          |  30,000 |   1–200,000 |
| `reservedPromptCharacters`   |   8,000 |   0–100,000 |
| `reservedResponseCharacters` |  12,000 |   0–100,000 |
| `maxPromptCharacters`        | 120,000 |   1–500,000 |
| `maxMetadataCharacters`      |  20,000 |   1–100,000 |
| `maxGuidanceCharacters`      |  24,000 |   1–100,000 |

The usable diff budget is the smaller of:

```text
maxDiffCharacters - reservedPromptCharacters - reservedResponseCharacters
maxPromptCharacters - 2,000 system reserve - maxMetadataCharacters
  - maxGuidanceCharacters - reservedResponseCharacters
```

Defaults therefore allow `min(60,000 - 8,000 - 12,000, 120,000 - 2,000 - 20,000 - 24,000 - 12,000) = 40,000` diff characters per batch. This is not a 60,000-character usable diff allowance. A nonpositive usable budget fails; an oversized individual patch is skipped, not split. Actual rendered prompt size plus response reserve is also checked before the provider request. Oversized metadata is truncated with a note; oversized guidance fails. Character counts do not predict model tokens or billing.

## Rules, ignores, and validation

`rules` accepts at most 100 entries. Each trimmed ID must be kebab-case and at most 128 characters; each trimmed description must contain 1–4,000 characters. Combined rendered `RULE id: description` guidance, including separators, is limited to 20,000 characters, independently of `maxGuidanceCharacters`.

`ignore.paths` accepts nonempty glob patterns compiled with picomatch. For a rename, either the old or the current path can exclude the entire patch. A missing policy (HTTP 404) uses defaults. A policy that cannot be read or decoded stops the review. Matching files are excluded **before** unsupported-file normalization and batching, and appear in skipped-file reporting. Generated files are not automatically ignored: configure paths explicitly.

Invalid YAML, unsupported versions, unknown keys at any level, and invalid values fail validation. When upgrading a version 1 policy, remove unrecognized nested keys and check rule limits before running reviews. Rules are untrusted review guidance, not system instructions, and cannot execute code or grant access to secrets.

## Provider settings

Select a provider in the CLI or Action. The repository YAML cannot choose an endpoint, model, authentication scheme or key. CLI flags override environment variables, which can also be loaded from a local `.env`. Explicitly switching away from the environment's provider discards its model and transport settings. The Action reads its [own inputs](github-actions.md#inputs).

| CLI                       | Environment                             | Default or requirement                                                                                    |
| ------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `--provider`              | `OSS_PR_REVIEWER_PROVIDER`              | `openai` (default), `openai-compatible` or `anthropic`.                                                   |
| `--model`                 | `OSS_PR_REVIEWER_MODEL`                 | Required for Anthropic and compatible endpoints.                                                          |
| Secret                    | `ANTHROPIC_API_KEY`                     | Required for Anthropic Messages.                                                                          |
| Secret                    | `OPENAI_API_KEY`                        | Required for OpenAI.                                                                                      |
| Secret                    | `OSS_PR_REVIEWER_API_KEY`               | Required for compatible bearer authentication.                                                            |
| `--base-url`              | `OSS_PR_REVIEWER_BASE_URL`              | Required compatible API root, e.g. `https://gateway.example.com/proxy/v1`.                                |
| `--auth-mode`             | `OSS_PR_REVIEWER_AUTH_MODE`             | `bearer` by default. Explicit `none` sends no Authorization header.                                       |
| `--response-format`       | `OSS_PR_REVIEWER_RESPONSE_FORMAT`       | Compatible default `json-object`, Anthropic default `json-schema`. Both allow `json-schema` and `prompt`. |
| `--token-parameter`       | `OSS_PR_REVIEWER_TOKEN_PARAMETER`       | `max_tokens` by default. Select `max_completion_tokens` when required.                                    |
| `--max-completion-tokens` | `OSS_PR_REVIEWER_MAX_COMPLETION_TOKENS` | Positive safe integer. Defaults to 4096.                                                                  |
| `--timeout-ms`            | `OSS_PR_REVIEWER_TIMEOUT_MS`            | 1 to 2147483647 per attempt. Defaults to 60000.                                                           |
| `--max-retries`           | `OSS_PR_REVIEWER_MAX_RETRIES`           | 0 to 10 additional attempts. Defaults to 2.                                                               |
| `--reasoning-effort`      | `OSS_PR_REVIEWER_REASONING_EFFORT`      | Omitted by default. Compatible only. Use `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`.    |
| `--temperature`           | `OSS_PR_REVIEWER_TEMPERATURE`           | `omit` by default. Use `0` when supported.                                                                |

The base URL, authentication mode, token parameter, reasoning effort and temperature apply only to compatible endpoints. This adapter appends `/chat/completions` to the API root, preserving path prefixes. Use HTTPS without user information, query or fragment. HTTP is accepted on `localhost`, `127.0.0.1` and `[::1]` only. Configure the final URL directly. The reviewer does not follow redirects.

For a local server without authentication, set `LOCAL_MODEL` to an installed model ID and run

```bash
node dist/cli/index.js review --repo owner/repository --pr 123 \
  --provider openai-compatible --base-url http://127.0.0.1:11434/v1 \
  --model "$LOCAL_MODEL" --auth-mode none --response-format prompt
```

Compatible endpoints must accept system and user messages, the selected output-token field, and return a non-streaming response with `choices[0].finish_reason: "stop"` and JSON text in `message.content`. The reviewer sends one model ID unchanged and never switches response modes automatically. Report serialization remains controlled by `--output-format`.

The compatible adapter can request `--response-format json-schema` on endpoints supporting strict Chat Completions schemas. The request uses a closed object schema with every finding field required and a nullable line number. Local validation checks positive lines and nonempty text. An unsupported format fails without a second request in a different mode. The default remains `json-object`.

Use decimal integers for the three request limits. Output caps apply independently of the repository's character budgets. Some routes count reasoning and final JSON against the same cap. Compare `usage.reasoningTokens` with `usage.outputTokens` in `--metrics` when a batch ends with `output_truncated`. A missing counter means usage is unknown.

The compatible adapter sends `reasoning_effort` only when configured. Check which levels the selected route accepts. A model may support reasoning without allowing the client to disable it. Request `none` to disable reasoning where supported, or try `low` and compare the results. If the endpoint rejects the setting, the reviewer does not retry with a different effort. See [runtime reliability](runtime-reliability.md) for metrics and partial results.

## Anthropic Messages

**Experimental in 0.7.0.** Automated tests use fixtures. Live Anthropic verification is pending.

Choose `--provider anthropic` and specify `--model`. Use a dedicated `ANTHROPIC_API_KEY`. The adapter posts to `https://api.anthropic.com/v1/messages` with the API key in `x-api-key` and `anthropic-version: 2026-10-21`. It rejects gateway options and ignores SDK endpoint overrides. See the [Messages API](https://platform.claude.com/docs/en/api/messages/create).

The default `json-schema` mode sends [structured output instructions](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) through `output_config.format`. For a model without this capability, explicitly select `--response-format prompt`. Both modes require a completed turn and a single JSON text block. Thinking blocks are ignored. Refusal, truncation, unexpected tools and invalid output fail the batch without switching models or modes.

The execution callback keeps reported input, output, cache-read and cache-write counts separate. Missing usage stays absent. The default cap is 4,096 output tokens per batch. The shared retry policy covers temporary failures including HTTP 529.

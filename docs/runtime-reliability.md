# Runtime reliability

OpenAI reviews default to `gpt-6-luna`. For that model, including an explicit
override, the client sends `reasoning_effort: "none"` so it can keep
`temperature: 0` under the [GPT-6 parameter rules](https://developers.openai.com/api/docs/guides/latest-model/gpt-6-astra).
Other model IDs receive `temperature: 0` without a reasoning override.

By default each batch allows up to three HTTP attempts (`maxRetries: 2`). The provider
disables SDK retries even for an injected OpenAI client.

By default each attempt has a 60,000 ms timeout. This is not a total review deadline: retries,
backoff waits, and additional batches add time. By default each OpenAI request sends
`max_completion_tokens: 4096`; this is a per-request output cap, not an aggregate PR
token or cost budget. Truncated, refused, filtered, and empty responses fail with
explicit errors. Custom models must support the Chat Completions parameters used
by the provider, including `max_completion_tokens`.

Default retry waits honor `retry-after-ms` or `Retry-After` (seconds or HTTP date)
up to 60 seconds. Longer hints return a retry-later error instead of retrying early.
`x-should-retry: false` stops retries. Without a valid delay hint, exponential
backoff starts at one second and caps at eight seconds. Connection failures and
HTTP 408, 409, 429, and 5xx responses are retryable, subject to the retry limit and
provider retry headers.

Use [CLI flags or environment variables](configuration.md#provider-settings) or [Action inputs](github-actions.md#inputs) to set request limits. Programmatic callers can also pass `OpenAiReviewOptions` as the fourth argument to `OpenAiReviewProvider`. Custom backoff and usage callbacks are programmatic options.

| Option                | Default                 | Behavior                                                                                                         |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `maxRetries`          | `2`                     | Number of retries after the initial attempt.                                                                     |
| `timeoutMs`           | `60000`                 | Timeout for each attempt.                                                                                        |
| `maxCompletionTokens` | `4096`                  | Value sent as `max_completion_tokens`.                                                                           |
| `backoffMs`           | Default scheduler above | Overrides the retry delay scheduler.                                                                             |
| `onUsage`             | Unset                   | Receives actual provider `CompletionUsage` when present, including responses rejected during content validation. |

The usage callback receives token usage only, without prompts or credentials. It
does not estimate missing usage, create CLI usage reports, or measure whole-PR
costs. Retries range from 0 to 10. Timers accept 1 to 2147483647 milliseconds and token limits must be positive safe integers.

Repository configuration rejects unknown keys in `review`, `ignore`, `context`,
and individual `rules` objects. For example, `review.minSeverty` fails validation
instead of silently falling back to the default severity.

The composite Action binds `comment-action`, `comment-id`, and `comment-url` to the
named `review` step's outputs, making them available to calling workflow steps.

## Compatible requests and execution metadata

All adapters use the same retry limit, per-attempt timeout and default 4,096-token cap. The compatible adapter sends [configurable fields](configuration.md#provider-settings) through Node fetch. The timeout includes reading the response body. Explicit quota exhaustion, authentication failures, unsupported parameters, refusals, invalid JSON and schema errors stop the review by default. No retry changes the destination or model.

All provider constructors accept an optional `onExecution` callback through request options. Pass options as the third argument to `OpenAiCompatibleReviewProvider(settings, apiKey, options)` or `AnthropicReviewProvider(settings, apiKey, options)`, or the fourth to `OpenAiReviewProvider`. The callback runs on a best-effort basis. Its failures are ignored and the review does not wait for asynchronous observers. Each attempted batch reports the provider ID, requested model, elapsed milliseconds, number of attempts and any error code. Usage is optional. The adapters preserve reported input, output, total, cached input and reasoning counts independently. Anthropic reports uncached input, cache reads and cache writes separately. Missing counters remain absent. These metrics do not change the report schema. OpenAI's existing `onUsage` callback remains available.

Enable `--metrics` or the Action input `metrics: 'true'` for one JSON line on stderr when each provider batch finishes. Use the one-based `batchNumber` to join parallel results. The model ID comes from trusted settings. Keep secrets out of model names. No patch, path, provider response text or request header is included. Final error diagnostics may follow the JSON lines. Usage describes the returned response when available and can exclude billed failures. A dry run emits no provider metrics.

## Partial reviews

`--allow-partial` keeps successful batches after a timeout, connection error, temporary service failure, context overflow, output truncation or invalid response. Retry limits apply first to retryable transport failures. Workers can schedule additional batches after a recoverable failure, which can increase total cost. Authentication, access, quota, rate limit, refusal, unsupported requests and unexpected failures still stop the run. If all planned batches fail, the command fails.

A partial report exits successfully and includes an incomplete-review warning, successful file count and skip reasons with batch numbers. Only successful results contribute to findings and risk. The Action rejects `allow-partial` with `post-comment` to protect a previous full review. A narrower selection with `--since-head` is independent of batch failure handling.

With `--batch-context` the reviewer appends up to 50 eligible paths from other batches as untrusted JSON data, using at most 2,000 spare prompt characters including the notice. The list may be shorter or omitted. Exclusions, incremental selection, patch availability and file budgets apply before this step. No other batch's patch is copied. The list cannot establish whether another file implements or tests a behavior.

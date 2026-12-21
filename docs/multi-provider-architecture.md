# Multi-provider architecture

One review selects one adapter, endpoint, credential and model before fetching the PR. Every batch uses the same instance. By default a provider failure ends the review after any allowed retries. [Partial mode](runtime-reliability.md#partial-reviews) can retain successful batches after selected failures. The reviewer never tries an alternate endpoint, model, provider or response mode.

- CLI options override environment settings. The Action passes explicit inputs and secrets. Repository YAML controls review policy only.
- The factory resolves an adapter from a closed registry. The default entry preserves existing OpenAI behavior. The compatible entry requires a model and API root supplied by the operator.
- Each adapter implements `ReviewProvider.review(ReviewInput)`. The review engine owns scheduling, file and line validation, deduplication and severity. Chat Completions adapters share prompt rendering, completion checks and local schema validation.
- The native Anthropic adapter uses a top-level system prompt, Messages content blocks, its own stop reasons and a dedicated API key. It shares HTTP timeout, redirect, retry and local review validation with the compatible adapter.
- Authentication and wire parameters belong to the adapter. The compatible transport uses Node fetch so OpenAI SDK credentials and custom headers cannot leak into it. Redirects are disabled.
- Execution callbacks receive per-batch timing, attempts, optional usage and outcome. These stay separate from report data. A future coordinator can implement the same interface with explicit opt-in and a separate data policy.

An external gateway may route internally. Operators requiring a single backend must pin it and disable fallback there before sending repository data.

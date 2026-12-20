# Roadmap

## Multi-provider milestone

1. Keep the review contract stable and isolate provider selection from GitHub and review policy.
2. Add an OpenAI-compatible Chat Completions adapter for gateways and local inference.
3. Normalize failures and optional execution metrics without changing report serialization.
4. Expose the same options through CLI and Action inputs. Test legacy and compatible paths independently.

## Later milestones

- Add native adapters when protocol-specific features justify them. Anthropic Messages is implemented. Gemini GenerateContent is a candidate.
- Improve evidence quality, incremental reviews and evaluation using real, approved review examples.
- Before changing JSON, define an opt-in versioned format, keep the existing serializer available and test readers against both formats. Document migration before changing defaults.

Multi-model review, automatic benchmarking, external plugins and cross-provider fallback are outside this milestone.

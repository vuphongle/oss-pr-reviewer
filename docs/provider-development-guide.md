# Adding a review provider

Read the [architecture](multi-provider-architecture.md) and [runtime limits](runtime-reliability.md) first. A new model behind a compatible endpoint usually needs only [configuration](configuration.md#provider-settings).

1. Implement `ReviewProvider` in `src/ai/`. Accept a `ReviewInput` and return a validated `ReviewResult`. Use the shared system instructions and `buildReviewPrompt`. Send only the rendered prompt for the assigned batch. The input's full PR object contains additional patches.
2. Validate required credentials, endpoint and model before fetching PR data. Keep vendor fields and authentication in the adapter. Register its credential key and builder in `src/ai/factory.ts`. Keep selection outside repository YAML.
3. For Chat Completions, reuse `chatMessages`, `executeChat` and `parseCompletion`. For another protocol, check the provider's own refusal and stop signals before passing the result to `parseReviewResult` or `parseJsonReviewResponse`. Reject incomplete or malformed data. Never convert failures to empty findings.
4. Bound requests and use one retry layer. Keep the original destination and model for every attempt. Map errors to safe categories without raw response content or credentials. Supply only counters with known semantics in `ProviderExecutionMetadata`.
5. Add transport tests for isolation, failure handling, retries, request parameters and usage. Include a compiled CLI and Action scenario when introducing inputs. Update help, configuration, Action secret handling and security documentation.

From the checkout, run `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and `npm run test:e2e`. The last command runs built entry points against a synthetic GitHub fixture and a loopback HTTP server.

Before claiming support for a hosted endpoint, run a separate smoke review of an approved fixture PR. Record the adapter, model, response mode and result. Check routing policy, token limits, summary and comment behavior separately. Keep secrets and raw patches out of diagnostics.

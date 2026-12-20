# Contributing

## Prerequisites

- Node.js 20.19+ on 20.x or 22.12+ on 22.x for the test toolchain
- npm
- Local tests use synthetic data and require no credentials. For live reviews, see [provider settings](docs/configuration.md#provider-settings) and configure GitHub access for the target repo.

## Setup

```bash
git clone https://github.com/vuphongle/oss-pr-reviewer.git
cd oss-pr-reviewer
npm ci
```

For live reviews you can copy `.env.example` to `.env` if you have no local configuration. Do not commit `.env` or credentials.

## Branch and pull request workflow

Start from the latest `main` and create a focused branch using the convention `feat/<name>`, `fix/<name>`, `docs/<name>`, `test/<name>`, or `chore/<name>`. Keep unrelated work out of the branch. Open a pull request against `main`; maintainers make the final merge decision.

## Development commands

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
npm run format
npm run format:check
```

`npm run typecheck` checks TypeScript in `src/` and `tests/` without emitting files. `npm run build` compiles only `src/` into `dist/`.

Add deterministic unit coverage for new behavior. Do not make tests call GitHub or OpenAI. Update README and the relevant `docs/` page when public behavior changes.

When changing repository configuration, preserve the trusted-base-commit boundary and add tests for invalid input, CLI precedence, rules, ignored paths, and budget behavior.

Pull requests should explain the behavior change, test evidence, security implications, and known limitations. Keep changes small and reviewable.

## Evaluation

Use the [offline scorer and measurement recipe](docs/evaluation.md) to compare saved reports with explicit labels. The starter dataset is synthetic; passing its tests does not establish model quality. Keep private PR content, credentials, and unverified “ground truth” out of public fixtures.

## Release checklist

Use the [0.5.0 candidate scope](CHANGELOG.md#050-in-preparation) and record the exact revision. Track live checks separately for each provider. Keep Anthropic experimental until a dedicated key and accessible model allow live verification.

1. From a clean release checkout, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Run `npm audit` and triage dependency advisories, distinguishing development tooling from shipped runtime paths; an advisory count alone does not prove exploitability. Record unresolved risks rather than applying unreviewed major upgrades. Review the final diff and update version/changelog/docs consistently. Do not commit generated `dist/` unless repository policy changes.
2. Run `npm pack --dry-run` to inspect the files, then `npm pack` to create the tarball. Verify the compiled CLI, runtime modules, declarations, package metadata, license, README and bundled dependencies. The CLI bundles `@octokit/rest` and its runtime dependencies from `npm ci` to keep fresh installs on the tested Node 20-compatible dependency tree. When updating the lockfile, review the bundled versions, licenses and audit results. Fixes to those dependencies require rebuilding and releasing the CLI.
3. On both Node 20 and 22, run `node tests/package.mjs /absolute/path/to/oss-pr-reviewer-<version>.tgz` from the checkout. CI uses this same test to install a single archive in clean temporary directories with `--engine-strict` and verify the executable version and review help. Live review checks follow below. The offline `npm run evaluate` recipe requires a source checkout.
4. Manually smoke-test the packaged CLI against a small consented PR with real credentials: save Markdown and JSON, verify exact reviewed head, expected coverage/skips, threshold behavior, and failure handling. Inspect output for sensitive content before sharing. Record commit, package hash, model, date, commands, and observed results; do not replace this with mocked test evidence.
5. Manually smoke-test the Action from the intended release commit in a controlled repository: summary-only mode, explicit comment create/update, stale-head handling after a push, permission/credential failures, and fork-secret restrictions. Check bounded summary/comment behavior and confirm the full local report is not assumed to be an uploaded artifact. Remove any test comments you own when appropriate.
6. Confirm the version does not collide with an existing npm release/tag and that the intended `v<version>` Git tag points to the reviewed commit. Create/push the tag and publish the tarball only as the authorized release action; neither `npm pack` nor a GitHub tag publishes to npm. Verify the resulting package/tag and update Action examples to the actual released version or reviewed commit. Do not move an existing release tag silently.

Record which checks were automated, which live smoke tests were performed, and any remaining manual gaps in release notes. Keep publication separate from preparing/reviewing the candidate.

## Hosted Action smoke test

For same-repository PRs changing the Action, its entry points or the smoke fixture, [the smoke workflow](.github/workflows/action-smoke.yml) runs the local composite on a real GitHub runner. It uses read-only GitHub permissions and a loopback fixture. It checks the reviewed head, synthetic summary text in the local report and skipped comment outputs. The Actions job summary is available for visual inspection. This covers neither live model accuracy nor permission to publish comments. Fork PRs use the existing offline tests.

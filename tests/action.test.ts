import { describe, expect, it, vi } from 'vitest';
import { Buffer } from 'node:buffer';

import {
  buildActionReviewOptions,
  parseActionInputs,
  redactSecrets,
} from '../src/action/inputs.js';
import { OpenAiReviewProvider } from '../src/ai/client.js';
import { OpenAiCompatibleReviewProvider } from '../src/ai/openai-compatible.js';
import { parsePullRequestEvent } from '../src/action/event.js';
import { writeActionReport } from '../src/action/output.js';
import { writeActionOutput } from '../src/action/output.js';
import {
  boundSummary,
  DEFAULT_SUMMARY_BUDGET_BYTES,
  SUMMARY_TRUNCATION_NOTICE,
} from '../src/action/summary.js';
import { assertActionCredentialsAvailable } from '../src/action/security.js';
import { publishActionComment } from '../src/action/comment.js';
import { OSS_PR_REVIEWER_MARKER } from '../src/github/comments.js';
import { readFile as readTextFile } from 'node:fs/promises';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL } from 'node:url';
import { parse as parseYaml } from 'yaml';

describe('GitHub Action inputs', () => {
  it('defaults to the same model as the CLI and provider', async () => {
    const action = parseYaml(await readTextFile(new URL('../action.yml', import.meta.url), 'utf8'));
    expect(action.inputs.model.default).toBeUndefined();
    expect(action.inputs['review-scope'].default).toBe('full');
    expect(action.inputs['openai-api-key'].required).toBe(false);
    const inputs = parseActionInputs({ GITHUB_TOKEN: 'github', OPENAI_API_KEY: 'openai' });
    expect(
      buildActionReviewOptions({ url: 'https://github.com/octo/project/pull/12' }, inputs).provider,
    ).toBeInstanceOf(OpenAiReviewProvider);
  });

  it('parses required credentials and optional review settings', () => {
    expect(
      parseActionInputs({
        GITHUB_TOKEN: 'github-token',
        OPENAI_API_KEY: 'openai-key',
        ACTION_MODEL: 'gpt-test',
        ACTION_MIN_SEVERITY: 'high',
        ACTION_POST_COMMENT: 'true',
      }),
    ).toEqual({
      githubToken: 'github-token',
      openaiApiKey: 'openai-key',
      model: 'gpt-test',
      minSeverity: 'high',
      postComment: true,
    });
  });

  it.each([
    { ACTION_REVIEW_SCOPE: '' },
    { ACTION_REVIEW_SCOPE: 'partial' },
    { ACTION_SINCE_HEAD: 'a'.repeat(40) },
    { ACTION_REVIEW_SCOPE: 'full', ACTION_SINCE_HEAD: 'a'.repeat(40) },
    { ACTION_REVIEW_SCOPE: 'incremental' },
    { ACTION_REVIEW_SCOPE: 'incremental', ACTION_SINCE_HEAD: ' ' },
    { ACTION_REVIEW_SCOPE: 'incremental', ACTION_SINCE_HEAD: 'main' },
    { ACTION_REVIEW_SCOPE: 'incremental', ACTION_SINCE_HEAD: 'g'.repeat(40) },
    {
      ACTION_REVIEW_SCOPE: 'incremental',
      ACTION_SINCE_HEAD: 'a'.repeat(40),
      ACTION_POST_COMMENT: 'true',
    },
  ])('rejects invalid or ambiguous review scope %#', (settings) => {
    expect(() => parseActionInputs({ GITHUB_TOKEN: 'github', ...settings })).toThrow(
      /review-scope|since-head|post-comment/,
    );
  });

  it('binds only incremental requests to the triggering event head', () => {
    const env = { GITHUB_TOKEN: 'github', OPENAI_API_KEY: 'key' };
    const event = {
      url: 'https://github.com/octo/project/pull/12',
      number: 12,
      headSha: 'b'.repeat(40),
      isFork: false,
    };
    const full = buildActionReviewOptions(event, parseActionInputs(env));
    expect(full.sinceHead).toBeUndefined();
    expect(full.expectedHeadSha).toBeUndefined();
    const sinceHead = 'a'.repeat(40);
    const partial = parseActionInputs({
      ...env,
      ACTION_REVIEW_SCOPE: 'incremental',
      ACTION_SINCE_HEAD: sinceHead,
    });
    expect(buildActionReviewOptions(event, partial)).toMatchObject({
      sinceHead,
      expectedHeadSha: event.headSha,
    });
  });

  it('rejects missing credentials and unsupported severity', () => {
    expect(() => parseActionInputs({ OPENAI_API_KEY: 'openai-key' })).toThrow(/GITHUB_TOKEN/);
    expect(() =>
      parseActionInputs({
        GITHUB_TOKEN: 'github-token',
        OPENAI_API_KEY: 'openai-key',
        ACTION_MIN_SEVERITY: 'urgent',
      }),
    ).toThrow(/severity/);
    expect(() =>
      parseActionInputs({
        GITHUB_TOKEN: 'github-token',
        OPENAI_API_KEY: 'openai-key',
        ACTION_POST_COMMENT: 'sometimes',
      }),
    ).toThrow(/post-comment/);
  });

  it('defaults comment publishing to disabled and accepts false explicitly', () => {
    expect(
      parseActionInputs({ GITHUB_TOKEN: 'github-token', OPENAI_API_KEY: 'openai-key' }).postComment,
    ).toBe(false);
    expect(
      parseActionInputs({
        GITHUB_TOKEN: 'github-token',
        OPENAI_API_KEY: 'openai-key',
        ACTION_POST_COMMENT: 'false',
      }).postComment,
    ).toBe(false);
  });

  it('maps action inputs to the existing review command contract', () => {
    expect(
      buildActionReviewOptions(
        { url: 'https://github.com/octo/project/pull/12' },
        {
          githubToken: 'github-token',
          openaiApiKey: 'openai-key',
          minSeverity: 'medium',
          postComment: false,
        },
      ),
    ).toEqual({
      url: 'https://github.com/octo/project/pull/12',
      minSeverity: 'medium',
      provider: expect.any(OpenAiReviewProvider),
    });
  });

  it('redacts action secrets from generated output and errors', () => {
    expect(redactSecrets('token=github-token key=openai-key', ['github-token', 'openai-key'])).toBe(
      'token=[REDACTED] key=[REDACTED]',
    );
  });
});

describe('GitHub pull request event', () => {
  it('extracts supported pull request metadata', () => {
    expect(
      parsePullRequestEvent({
        action: 'synchronize',
        pull_request: {
          number: 12,
          html_url: 'https://github.com/octo/project/pull/12',
          head: { sha: 'head-sha' },
        },
      }),
    ).toEqual({
      url: 'https://github.com/octo/project/pull/12',
      number: 12,
      isFork: undefined,
      headSha: 'head-sha',
    });
  });

  it('marks pull requests from fork repositories without changing the event source', () => {
    expect(
      parsePullRequestEvent({
        action: 'opened',
        pull_request: {
          number: 12,
          html_url: 'https://github.com/octo/project/pull/12',
          base: { repo: { full_name: 'octo/project' } },
          head: { repo: { full_name: 'contributor/project' }, sha: 'head-sha' },
        },
      }).isFork,
    ).toBe(true);
  });

  it('recognizes same-repository pull requests as non-fork events', () => {
    expect(
      parsePullRequestEvent({
        action: 'reopened',
        pull_request: {
          number: 12,
          html_url: 'https://github.com/octo/project/pull/12',
          base: { repo: { full_name: 'octo/project' } },
          head: { repo: { full_name: 'octo/project' }, sha: 'head-sha' },
        },
      }).isFork,
    ).toBe(false);
  });

  it('allows no-auth only when the event confirms both repositories match the PR', () => {
    const repo = { full_name: 'octo/project' };
    const event = (headRepo: typeof repo | null) =>
      parsePullRequestEvent({
        action: 'opened',
        pull_request: {
          html_url: 'https://github.com/octo/project/pull/12',
          base: { repo },
          head: { repo: headRepo, sha: 'head-sha' },
        },
      });
    const environment = { ACTION_PROVIDER: 'openai-compatible', ACTION_AUTH_MODE: 'none' };
    expect(() => assertActionCredentialsAvailable(event(null), environment)).toThrow(/verified/);
    expect(() => assertActionCredentialsAvailable(event(repo), environment)).not.toThrow();
  });

  it('explains why fork workflows cannot review without an OpenAI secret', () => {
    expect(() =>
      assertActionCredentialsAvailable(
        {
          url: 'https://github.com/octo/project/pull/12',
          number: 12,
          isFork: true,
          headSha: 'head-sha',
        },
        {},
      ),
    ).toThrow(/does not expose repository secrets to pull_request workflows from forks/);
  });

  it('rejects unsupported actions and missing pull request metadata', () => {
    expect(() =>
      parsePullRequestEvent({
        action: 'closed',
        pull_request: { number: 12, html_url: 'https://github.com/octo/project/pull/12' },
      }),
    ).toThrow(/opened, synchronize, or reopened/);
    expect(() => parsePullRequestEvent({ action: 'opened' })).toThrow(/pull_request/);
  });
});

describe('GitHub Action security documentation', () => {
  it('documents fork secret limitations and the pull_request trust model', async () => {
    const security = await readTextFile(new URL('../SECURITY.md', import.meta.url), 'utf8');
    expect(security).toMatch(/pull_request/);
    expect(security).toMatch(/fork/i);
    expect(security).toMatch(/pull_request_target/);
    expect(security).toMatch(/GITHUB_STEP_SUMMARY/);
  });

  it('keeps the documented workflow on pull_request with read-only permissions', async () => {
    const workflow = await readTextFile(
      new URL('../examples/github-actions/basic.yml', import.meta.url),
      'utf8',
    );
    expect(workflow).toMatch(/pull_request:/);
    expect(workflow).toMatch(/contents: read/);
    expect(workflow).toMatch(/pull-requests: read/);
    expect(workflow).toMatch(/concurrency:/);
    expect(workflow).toMatch(/cancel-in-progress: true/);
    expect(workflow).toMatch(/github\.event\.pull_request\.number/);
    expect(workflow).toMatch(/vuphongle\/oss-pr-reviewer@[0-9a-f]{40}\s/);
    expect(workflow).not.toMatch(/pull_request_target/);
  });

  it('documents explicit write permission for opt-in comment mode', async () => {
    const workflow = await readTextFile(
      new URL('../examples/github-actions/comment.yml', import.meta.url),
      'utf8',
    );
    expect(workflow).toMatch(/pull_request:/);
    expect(workflow).toMatch(/pull-requests: write/);
    expect(workflow).toMatch(/post-comment: true/);
    expect(workflow).toMatch(/concurrency:/);
    expect(workflow).toMatch(/cancel-in-progress: true/);
    expect(workflow).toMatch(/vuphongle\/oss-pr-reviewer@[0-9a-f]{40}\s/);
    expect(workflow).not.toMatch(/pull_request_target/);
  });

  it('declares opt-in comment mode and stable outputs in action.yml', async () => {
    const action = await readTextFile(new URL('../action.yml', import.meta.url), 'utf8');
    expect(action).toMatch(/post-comment:/);
    expect(action).toMatch(/default: 'false'/);
    expect(action).toMatch(/comment-action:/);
    expect(action).toMatch(/comment-id:/);
    expect(action).toMatch(/comment-url:/);
  });

  it('maps every declared output to the composite review step', async () => {
    const action: {
      outputs: Record<string, { value: string }>;
      runs: { steps: Array<{ id?: string; run?: string }> };
    } = parseYaml(await readTextFile(new URL('../action.yml', import.meta.url), 'utf8'));

    expect(
      Object.fromEntries(
        Object.entries(action.outputs).map(([name, output]) => [name, output.value]),
      ),
    ).toEqual({
      'comment-action': "${{ steps.review.outputs['comment-action'] }}",
      'comment-id': "${{ steps.review.outputs['comment-id'] }}",
      'comment-url': "${{ steps.review.outputs['comment-url'] }}",
    });
    expect(action.runs.steps.find((step) => step.id === 'review')?.run).toContain(
      'node "$ACTION_PATH/dist/action/main.js"',
    );
  });
});

describe('GitHub Action report output', () => {
  it('writes the report and appends the same Markdown to the job summary', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'oss-pr-reviewer-action-'));
    const reportPath = join(directory, 'report.md');
    const summaryPath = join(directory, 'summary.md');

    await writeActionReport('# Report\n', reportPath, summaryPath);

    await expect(readFile(reportPath, 'utf8')).resolves.toBe('# Report\n');
    await expect(readFile(summaryPath, 'utf8')).resolves.toBe('# Report\n');
  });

  it('bounds oversized summaries by UTF-8 bytes and prioritizes severe findings', () => {
    const report = [
      '# PR Review Report',
      '',
      '## Pull Request',
      '',
      '- Title: 漢字',
      '',
      '## Findings',
      '',
      '### LOW - Bug',
      '',
      'low finding '.repeat(30),
      '',
      '### CRITICAL - Security',
      '',
      'critical finding',
      '',
      '## Review Statistics',
      '',
      '- Findings: 2',
    ].join('\n');
    const summary = boundSummary(report, 300);

    expect(Buffer.byteLength(summary, 'utf8')).toBeLessThanOrEqual(300);
    expect(summary).toContain('CRITICAL - Security');
    expect(summary).toContain(SUMMARY_TRUNCATION_NOTICE);
    expect(Buffer.byteLength(summary, 'utf8')).toBeLessThanOrEqual(DEFAULT_SUMMARY_BUDGET_BYTES);
  });

  it('retains the report header and critical findings when the summary is oversized', () => {
    const report = [
      '# PR Review Report',
      '',
      '## Pull Request',
      '',
      '- Title: Large summary',
      '',
      '## Summary',
      '',
      'x'.repeat(5_000),
      '',
      '## Findings',
      '',
      '### LOW - Bug',
      '',
      'low finding',
      '',
      '### CRITICAL - Security',
      '',
      'critical finding',
    ].join('\n');
    const summary = boundSummary(report, 500);

    expect(summary).toContain('# PR Review Report');
    expect(summary).toContain('## Findings');
    expect(summary).toContain('CRITICAL - Security');
    expect(summary).toContain(SUMMARY_TRUNCATION_NOTICE);
    expect(Buffer.byteLength(summary, 'utf8')).toBeLessThanOrEqual(500);
  });

  it('writes stable action outputs using the GitHub output protocol', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'oss-pr-reviewer-action-output-'));
    const outputPath = join(directory, 'output');

    await writeActionOutput(outputPath, { 'comment-action': 'created', 'comment-id': '22' });

    const output = await readFile(outputPath, 'utf8');
    expect(output).toMatch(/comment-action<<.*\ncreated\n/);
    expect(output).toMatch(/comment-id<<.*\n22\n/);
  });

  it('does not call GitHub comments when comment mode is disabled', async () => {
    const client = { listComments: vi.fn() };
    await expect(
      publishActionComment(
        client as never,
        {
          url: 'https://github.com/octo/project/pull/7',
          number: 7,
          isFork: false,
          headSha: 'head-sha',
        },
        '## Review',
        false,
        'head-sha',
      ),
    ).resolves.toBeUndefined();
    expect(client.listComments).not.toHaveBeenCalled();
  });

  it('publishes the existing report when comment mode is enabled', async () => {
    const client = {
      listComments: vi.fn().mockResolvedValue([]),
      createComment: vi.fn().mockResolvedValue({ id: 22, htmlUrl: 'https://example.test/c/22' }),
      getPullRequestHeadSha: vi.fn().mockResolvedValue('head-sha'),
    };
    await expect(
      publishActionComment(
        client as never,
        {
          url: 'https://github.com/octo/project/pull/7',
          number: 7,
          isFork: false,
          headSha: 'head-sha',
        },
        '## Review',
        true,
        'head-sha',
      ),
    ).resolves.toEqual({ action: 'created', id: 22, htmlUrl: 'https://example.test/c/22' });
    expect(client.createComment).toHaveBeenCalledWith(
      { owner: 'octo', repository: 'project' },
      7,
      `${OSS_PR_REVIEWER_MARKER}\n\n## Review`,
    );
  });
});

describe('Action reviewed SHA publication', () => {
  const event = {
    url: 'https://github.com/octo/project/pull/7',
    number: 7,
    isFork: false,
    headSha: 'event-head',
  };
  it.each([
    ['event-head', false],
    ['reviewed-head', true],
    ['newer-head', false],
  ])(
    'compares reviewed SHA with current %s regardless of event SHA',
    async (current, publishes) => {
      const client = {
        listComments: vi.fn().mockResolvedValue([]),
        createComment: vi.fn().mockResolvedValue({ id: 22 }),
        getPullRequestHeadSha: vi.fn().mockResolvedValue(current),
      };
      await publishActionComment(
        client as never,
        event,
        'Review of reviewed-head',
        true,
        'reviewed-head',
      );
      expect(client.createComment).toHaveBeenCalledTimes(publishes ? 1 : 0);
    },
  );
});

describe('compatible Action credentials', () => {
  const event = {
    url: 'https://github.com/octo/project/pull/12',
    number: 12,
    isFork: false,
    headSha: 'head',
  };
  const environment = {
    GITHUB_TOKEN: 'github',
    ACTION_PROVIDER: 'openai-compatible',
    ACTION_MODEL: 'reviewer',
    ACTION_BASE_URL: 'https://example.test/v1',
  };
  it('uses explicit compatible settings without an OpenAI key', () => {
    const inputs = parseActionInputs({ ...environment, ACTION_API_KEY: 'gateway' });
    expect(buildActionReviewOptions(event, inputs).provider).toBeInstanceOf(
      OpenAiCompatibleReviewProvider,
    );
  });
  it('rejects missing compatible secrets even with an OpenAI key', () => {
    const inputs = parseActionInputs({ ...environment, OPENAI_API_KEY: 'secret' });
    expect(() => buildActionReviewOptions(event, inputs)).toThrow(/api-key/);
    expect(() =>
      assertActionCredentialsAvailable(
        { isFork: true },
        { ...environment, OPENAI_API_KEY: 'secret' },
      ),
    ).toThrow(/fork/);
    expect(() =>
      assertActionCredentialsAvailable(
        { isFork: true },
        { ...environment, ACTION_AUTH_MODE: 'none', ACTION_API_KEY: 'unused' },
      ),
    ).toThrow(/fork/);
  });
});

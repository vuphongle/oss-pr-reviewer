// Drive the compiled entry points with synthetic GitHub reads and a real loopback HTTP server.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

test('the built CLI reports the package version', async () => {
  const metadata = JSON.parse(await readFile('package.json', 'utf8'));
  const { stdout } = await promisify(execFile)(process.execPath, [
    'dist/cli/index.js',
    '--version',
  ]);
  assert.equal(stdout.trim(), metadata.version);
});

test('compiled CLI and composite Action review the same synthetic PR', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'review-e2e-'));
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/fail/')) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: { message: 'do-not-echo upstream-secret' } }));
      return;
    }
    if (req.url.startsWith('/partial/') && body.includes('second.js')) {
      res.end(JSON.stringify({ choices: [{ finish_reason: 'length' }] }));
      return;
    }
    const result = { summary: 'Local E2E result', riskLevel: 'unknown', findings: [] };
    if (req.url === '/anthropic/messages') {
      assert.equal(req.headers['x-api-key'], 'native-only');
      assert.equal(req.headers.authorization, undefined);
      res.end(
        JSON.stringify({
          type: 'message',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: JSON.stringify(result) }],
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({
        usage: {
          prompt_tokens: 30,
          completion_tokens: 10,
          prompt_tokens_details: { cached_tokens: 3, cache_write_tokens: 4 },
          completion_tokens_details: { reasoning_tokens: 8 },
          private: 'secret-text',
        },
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }],
      }),
    );
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const baseline = 'a'.repeat(40);
  const current = 'b'.repeat(40);
  const preload = join(dir, 'mock-github.mjs');
  await writeFile(
    preload,
    `
    const fetch = globalThis.fetch;
    globalThis.fetch=async (url,init)=>{
      const {origin,pathname}=new URL(url);
      if(String(url)==='https://api.anthropic.com/v1/messages') return fetch('${root}/anthropic/messages',init);
      if(origin==='${root}') return fetch(url,init);
      if(origin!=='https://api.github.com') throw Error('Unexpected network request');
      if(pathname.endsWith('/compare/${baseline}...${current}')) return Response.json({
        status:'ahead',ahead_by:1,behind_by:0,base_commit:{sha:'${baseline}'},merge_base_commit:{sha:'${baseline}'},
        commits:[{sha:'${current}'}],files:[{filename:'other.js',status:'modified'}]
      });
      if(pathname.endsWith('/pulls/2')) return Response.json({base:{sha:'base'},head:{sha:'${current}'},changed_files:2,title:'Batches'});
      if(pathname.endsWith('/pulls/2/files')) return Response.json(['first.js','second.js'].map(filename=>({filename,status:'added',additions:1,deletions:0,patch:'@@ -0,0 +1 @@\\n+syntheticPatch()'})));
      if(pathname.endsWith('/contents/.oss-pr-reviewer.yml') && process.env.POLICY) { const policy=Buffer.from('version: 1\\ncontext:\\n  maxFilesPerBatch: 1'); return Response.json({type:'file',encoding:'base64',size:policy.length,content:policy.toString('base64')}); }
      if(pathname.endsWith('/pulls/1')) return Response.json({base:{sha:'base'},head:{sha:'${current}'},changed_files:1,title:'Example'});
      if(pathname.endsWith('/pulls/1/files')) return Response.json([{filename:'a.js',status:'added',additions:1,deletions:0,patch:'@@ -0,0 +1 @@\\n+syntheticPatch()'}]);
      if(pathname.endsWith('/contents/.oss-pr-reviewer.yml')) return Response.json({}, {status:404});
      throw Error('Unexpected GitHub request');
    };
  `,
  );
  const run = (entry, args, env) =>
    promisify(execFile)(
      process.execPath,
      ['--import', pathToFileURL(preload).href, resolve('dist', entry), ...args],
      { cwd: dir, env: { OPENAI_BASE_URL: root + '/legacy', ...env }, timeout: 10000 },
    );
  const cli = (args, env) =>
    run('cli/index.js', ['review', '--repo', 'demo/test', '--pr', '1', ...args], env);
  await assert.rejects(
    cli(['--min-severity', ''], { OPENAI_API_KEY: 'legacy-key' }),
    /Unsupported severity/,
  );
  assert.equal(requests.length, 0);
  const output = join(dir, 'preview.json');
  const preview = await cli(['--dry-run', '--output-format', 'json', '--output', output], {});
  assert.equal(preview.stdout, '');
  const plan = JSON.parse(await readFile(output, 'utf8'));
  assert.equal(plan.dryRun, true);
  assert.equal(plan.headSha, current);
  assert.deepEqual(plan.batches, [['a.js']]);
  const partial = await cli(['--dry-run', '--since-head', baseline], {});
  assert.match(partial.stdout, /Partial review/);
  assert.match(partial.stdout, /Selected files: 0 of 1/);
  assert.match(partial.stdout, /outside incremental comparison/);
  const same = await cli(['--since-head', current], { OPENAI_API_KEY: 'legacy-key' });
  assert.match(same.stdout, /Partial review/);
  assert.equal(requests.length, 0);
  const legacy = await cli([], { OPENAI_API_KEY: 'legacy-key' });
  assert.match(legacy.stdout, /Local E2E result/);
  const local = await cli(
    [
      '--provider',
      'openai-compatible',
      '--auth-mode',
      'none',
      '--base-url',
      root + '/local',
      '--model',
      'local/id',
      '--response-format',
      'prompt',
      '--reasoning-effort',
      'none',
      '--output-format',
      'json',
    ],
    { OSS_PR_REVIEWER_REASONING_EFFORT: 'high' },
  );
  assert.equal(JSON.parse(local.stdout).result.summary, 'Local E2E result');
  assert.equal(requests[1].body.reasoning_effort, 'none');
  assert.equal(requests[1].body.response_format, undefined);
  assert.equal(requests[1].body.model, 'local/id');
  const settings = {
    OSS_PR_REVIEWER_PROVIDER: 'openai-compatible',
    OSS_PR_REVIEWER_BASE_URL: root + '/gateway',
    OSS_PR_REVIEWER_MODEL: 'custom',
    OSS_PR_REVIEWER_API_KEY: 'gateway-key',
    OSS_PR_REVIEWER_REASONING_EFFORT: 'low',
  };
  const gateway = await cli(
    [
      '--metrics',
      '--max-completion-tokens',
      '8192',
      '--timeout-ms',
      '8000',
      '--max-retries',
      '0',
      '--response-format',
      'json-schema',
    ],
    { ...settings, OSS_PR_REVIEWER_MAX_COMPLETION_TOKENS: '512', OPENAI_API_KEY: 'unused' },
  );
  const metric = JSON.parse(gateway.stderr);
  assert.equal(metric.batchNumber, 1);
  assert.equal(metric.attempts, 1);
  assert.deepEqual(metric.usage, {
    inputTokens: 30,
    outputTokens: 10,
    cachedInputTokens: 3,
    cacheWriteTokens: 4,
    reasoningTokens: 8,
  });
  assert.doesNotMatch(gateway.stderr, /syntheticPatch|secret-text|gateway-key|Local E2E/);
  assert.equal(requests[2].body.max_tokens, 8192);
  assert.equal(requests[2].body.reasoning_effort, 'low');
  const format = requests[2].body.response_format;
  assert.equal(format.type, 'json_schema');
  assert.equal(format.json_schema.strict, true);
  assert.equal(format.json_schema.schema.properties.findings.items.additionalProperties, false);
  assert.equal(gateway.stdout, legacy.stdout);
  const action = parse(await readFile('action.yml', 'utf8'));
  const event = join(dir, 'event.json');
  await writeFile(
    event,
    JSON.stringify({
      action: 'opened',
      pull_request: {
        number: 1,
        html_url: 'https://github.com/demo/test/pull/1',
        head: { sha: current },
      },
    }),
  );
  for (const [mode, inputs] of Object.entries({
    incremental: {
      'openai-api-key': 'legacy-key',
      'review-scope': 'incremental',
      'since-head': baseline,
    },
    legacy: { 'openai-api-key': 'legacy-key' },
    gateway: {
      provider: 'openai-compatible',
      'api-key': 'gateway-key',
      'base-url': root + '/gateway',
      model: 'custom',
      'token-parameter': 'max_completion_tokens',
      'reasoning-effort': 'medium',
      'max-completion-tokens': '6144',
      'timeout-ms': '8000',
      'max-retries': '0',
      'response-format': 'json-schema',
      metrics: 'true',
      'allow-partial': 'true',
      'batch-context': 'true',
    },
    anthropic: { provider: 'anthropic', 'anthropic-api-key': 'native-only', model: 'test-native' },
  })) {
    const env = {
      RUNNER_TEMP: dir,
      GITHUB_EVENT_PATH: event,
      GITHUB_STEP_SUMMARY: join(dir, mode + '.md'),
      GITHUB_OUTPUT: join(dir, mode + '.out'),
    };
    inputs['github-token'] = 'github-only';
    for (const [key, expr] of Object.entries(
      action.runs.steps.find((s) => s.id === 'review').env,
    )) {
      const input = expr.match(/inputs\.([\w-]+)/)?.[1];
      if (input) env[key] = inputs[input] ?? action.inputs[input].default ?? '';
    }
    const { stderr } = await run('action/main.js', [], env);
    if (mode === 'gateway') assert.equal(JSON.parse(stderr).model, 'custom');
    else assert.equal(stderr, '');
    const summary = await readFile(env.GITHUB_STEP_SUMMARY, 'utf8');
    if (mode === 'incremental') {
      assert.match(summary, /Partial review/);
      assert.ok(summary.includes(baseline));
      assert.match(summary, /outside incremental comparison/);
      assert.doesNotMatch(summary, /Local E2E result/);
    } else {
      assert.equal(summary.trim(), legacy.stdout.trim());
    }
    assert.match(await readFile(env.GITHUB_OUTPUT, 'utf8'), /comment-action<<.*\nskipped/);
  }
  const native = await cli(['--provider', 'anthropic', '--model', 'test-native'], {
    ANTHROPIC_API_KEY: 'native-only',
  });
  assert.equal(native.stdout, legacy.stdout);
  assert.equal(requests[4].body.max_completion_tokens, 6144);
  assert.equal(requests[4].body.reasoning_effort, 'medium');
  assert.deepEqual(requests[4].body.response_format, format);
  assert.equal(requests[0].body.model, requests[3].body.model);
  await assert.rejects(
    cli(['--metrics'], {
      ...settings,
      OSS_PR_REVIEWER_BASE_URL: root + '/fail',
      OPENAI_API_KEY: 'unused',
    }),
    (error) => {
      assert.match(error.stderr, /authentication failed/);
      assert.equal(JSON.parse(error.stderr.split('\n')[0]).errorCode, 'authentication');
      assert.doesNotMatch(error.stderr, /upstream-secret|gateway-key|unused/);
      return true;
    },
  );
  assert.deepEqual(
    requests.map((r) => [r.path, r.auth]),
    [
      ['/legacy/chat/completions', 'Bearer legacy-key'],
      ['/local/chat/completions', undefined],
      ['/gateway/chat/completions', 'Bearer gateway-key'],
      ['/legacy/chat/completions', 'Bearer legacy-key'],
      ['/gateway/chat/completions', 'Bearer gateway-key'],
      ['/anthropic/messages', undefined],
      ['/anthropic/messages', undefined],
      ['/fail/chat/completions', 'Bearer gateway-key'],
    ],
  );
  const partialEnv = { ...settings, OSS_PR_REVIEWER_BASE_URL: root + '/partial', POLICY: '1' };
  const args = [
    'review',
    '--repo',
    'demo/test',
    '--pr',
    '2',
    '--output-format',
    'json',
    '--metrics',
  ];
  await assert.rejects(run('cli/index.js', args, partialEnv), /output token limit/);
  const kept = await run('cli/index.js', [...args, '--allow-partial'], partialEnv);
  const report = JSON.parse(kept.stdout);
  assert.match(report.result.summary, /Incomplete review/);
  assert.equal(report.reviewedFileCount, 1);
  assert.deepEqual(report.skippedFiles, [
    { path: 'second.js', reason: 'batch 2 failed (output_truncated)' },
  ]);
  const metrics = kept.stderr
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(metrics.length, 2);
  assert.equal(metrics.find((m) => m.batchNumber === 2).errorCode, 'output_truncated');
  for (const request of requests)
    assert.match(request.body.messages.at(-1).content, /syntheticPatch/);
});

// The default mode verifies the four source/test pairs locally. Live mode spends API credit.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { OpenAiCompatibleReviewProvider } from '../../../dist/ai/openai-compatible.js';
import { planReview, reviewPullRequest } from '../../../dist/review/reviewer.js';
import { DEFAULT_REPOSITORY_CONFIG } from '../../../dist/config/repository.js';

const [, , dir, mode] = process.argv;
assert(dir && (!mode || mode === '--live'), 'Usage: node run.mjs PRIVATE_INPUT_DIRECTORY [--live]');
const probes = JSON.parse(readFileSync(new URL('./probes.json', import.meta.url)));
const config = { ...DEFAULT_REPOSITORY_CONFIG, context: { maxFilesPerBatch: 20 } };
const jobs = [];
for (const { pr, digests } of probes) {
  for (const [variant, digest] of Object.entries(digests)) {
    const name = pr.number + '-' + variant;
    const data = readFileSync(join(dir, name + '.json'));
    assert.equal(createHash('sha256').update(data).digest('hex'), digest);
    const input = JSON.parse(data);
    const plan = planReview(input, config, 1);
    assert.equal(plan.batches.length, 1);
    assert.equal(plan.coverage.skippedFiles.length, 0);
    jobs.push({ name, digest, input });
  }
}
process.stdout.write(`Verified ${jobs.length} inputs, one batch each.\n`);
if (mode === '--live') {
  const {
    OSS_PR_REVIEWER_API_KEY: key,
    OSS_PR_REVIEWER_BASE_URL: baseUrl,
    OSS_PR_REVIEWER_MODEL: model,
  } = process.env;
  assert(
    key && baseUrl && model,
    'Set the three compatible provider variables in the study guide.',
  );
  const metrics = [];
  const provider = new OpenAiCompatibleReviewProvider(
    { model, baseUrl, responseFormat: 'json-schema' },
    key,
    {
      maxRetries: 0,
      timeoutMs: 180000,
      maxCompletionTokens: 8192,
      onExecution: (data) => metrics.push(data),
    },
  );
  const output = join(dir, 'reports');
  mkdirSync(output, { mode: 0o700 });
  for (const { name, digest, input } of jobs) {
    metrics.length = 0;
    const row = { digest, metrics };
    try {
      row.review = await reviewPullRequest(input, provider, 'low', config, 1);
    } catch (error) {
      if (!['invalid_response', 'output_truncated', 'timeout'].includes(error.code)) throw error;
      row.error = error.code;
    }
    const text = JSON.stringify(row);
    assert(!text.includes(key), 'Sensitive output blocked.');
    writeFileSync(join(output, name + '.json'), text + '\n', { flag: 'wx', mode: 0o600 });
  }
}

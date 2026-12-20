// Exercise the installed binary outside the checkout, with no access to its node_modules.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

assert.equal(process.argv.length, 3, 'Pass exactly one npm pack archive');
const archive = resolve(process.argv[2]);
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const cwd = mkdtempSync(join(tmpdir(), 'review-install-'));
try {
  execFileSync(
    'npm',
    ['install', '--engine-strict', '--ignore-scripts', '--no-audit', '--no-fund', archive],
    {
      cwd,
      stdio: 'inherit',
    },
  );
  const cli = join(cwd, 'node_modules/.bin/oss-pr-reviewer');
  const options = { cwd, encoding: 'utf8' };
  assert.equal(execFileSync(cli, ['--version'], options).trim(), version);
  assert.match(execFileSync(cli, ['review', '--help'], options), /--provider/);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}

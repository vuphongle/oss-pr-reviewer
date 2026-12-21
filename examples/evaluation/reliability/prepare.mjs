// Reconstruct controlled variants without running code from the historical PRs.
import { URL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import process from 'node:process';
import { join } from 'node:path';

const dir = process.argv[2];
assert(dir, 'Provide a private output directory');
const cases = JSON.parse(readFileSync(new URL('./probes.json', import.meta.url)));
for (const { pr, path, from, to, digests } of cases) {
  const files = JSON.parse(
    execFileSync('gh', [
      'api',
      `repos/${pr.owner}/${pr.repository}/pulls/${pr.number}/files`,
      '--jq',
      '[.[]|{path:.filename,status,additions,deletions,patch}]',
    ]),
  );
  assert.equal(files.length, pr.changedFileCount);
  const target = files.find((f) => f.path === path);
  assert.equal(target.patch.split(from).length, 2);
  for (const variant of ['original', 'mutation']) {
    if (variant === 'mutation') target.patch = target.patch.replace(from, to);
    for (const scope of ['source', 'tests']) {
      const subset = files.filter(
        (f) => f.path.startsWith('src/') || (scope === 'tests' && f.path.startsWith('tests/')),
      );
      const data = JSON.stringify({ ...pr, changedFileCount: subset.length, files: subset });
      const key = variant + '-' + scope;
      assert.equal(createHash('sha256').update(data).digest('hex'), digests[key]);
      writeFileSync(join(dir, pr.number + '-' + key + '.json'), data, { flag: 'wx', mode: 0o600 });
    }
  }
}

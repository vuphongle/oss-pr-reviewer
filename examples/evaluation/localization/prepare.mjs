// Reconstruct one source-only case. Upstream code is never executed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const row = cases.find((item) => String(item.pr) === process.argv[2]);
if (!row || process.argv.length !== 3) throw new Error('Expected one localization case ID.');

const { owner, repository, upstreamPr, base, head, title, path, reverse } = row;
const endpoint = 'repos/' + owner + '/' + repository + '/pulls/' + upstreamPr;
const read = (suffix) =>
  JSON.parse(
    execFileSync('gh', ['api', '--hostname', 'github.com', endpoint + suffix], {
      encoding: 'utf8',
    }),
  );
const pr = read('');
if (
  !pr.merged ||
  pr.head.sha !== (reverse ? base : head) ||
  pr.base.sha !== (reverse ? head : base)
) {
  throw new Error('Upstream revision changed.');
}
const source = read('/files').find((file) => file.filename === path);
if (source?.status !== 'modified' || !source.patch) throw new Error('Missing source patch.');

const snapshot = JSON.stringify({
  owner,
  repository,
  number: upstreamPr,
  title,
  body: '',
  baseSha: base,
  headSha: head,
  changedFileCount: 1,
  files: [
    {
      path,
      status: source.status,
      additions: reverse ? source.deletions : source.additions,
      deletions: reverse ? source.additions : source.deletions,
      patch: reverse ? reversePatch(source.patch) : source.patch,
    },
  ],
});
if (createHash('sha256').update(snapshot).digest('hex') !== row.sha256) {
  throw new Error('Unexpected snapshot. Verify the upstream patch before evaluating.');
}
process.stdout.write(snapshot);

// Swap hunk coordinates and keep deletions before additions in each replacement.
function reversePatch(patch) {
  const result = [];
  const pending = [];
  for (const line of patch.split('\n')) {
    if (line.startsWith('-')) pending.push('+' + line.slice(1));
    else if (line.startsWith('+')) result.push('-' + line.slice(1));
    else {
      result.push(
        ...pending,
        line.replace(/^@@ -(\d+(?:,\d+)?) \+(\d+(?:,\d+)?) @@/, '@@ -$2 +$1 @@'),
      );
      pending.length = 0;
    }
  }
  return [...result, ...pending].join('\n');
}

import { URL } from 'node:url';
// Rebuild one public input. This script does not run PR code or contact a model.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';

const [, , split, number] = process.argv;
if (!['development', 'held-out'].includes(split) || !/^\d+$/.test(number)) {
  throw new Error('Expected development or held-out followed by a PR number.');
}
const cases = JSON.parse(readFileSync(new URL('./' + split + '.json', import.meta.url), 'utf8'));
const label = cases.find((item) => String(item.pr) === number);
if (!label) throw new Error('PR not present in this split.');

const endpoint = 'repos/vuphongle/oss-pr-reviewer/pulls/' + label.pr;
const read = (path) =>
  JSON.parse(execFileSync('gh', ['api', '--hostname', 'github.com', path], { encoding: 'utf8' }));
const pr = read(endpoint);
if (
  pr.head.sha !== label.head ||
  pr.base.sha !== label.base ||
  pr.changed_files !== label.fileCount
) {
  throw new Error('PR revision or file count changed.');
}
const files = read(endpoint + '/files?per_page=100');
const snapshot = JSON.stringify({
  owner: 'vuphongle',
  repository: 'oss-pr-reviewer',
  number: label.pr,
  title: label.title,
  body: '',
  baseSha: label.base,
  headSha: label.head,
  changedFileCount: label.fileCount,
  files: files.map((file) => ({
    path: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    patch: file.patch,
    previousPath: file.previous_filename,
  })),
});
if (
  files.length !== label.fileCount ||
  createHash('sha256').update(snapshot).digest('hex') !== label.sha256
) {
  throw new Error('Patch snapshot changed. Stop and investigate before evaluating.');
}
process.stdout.write(snapshot);

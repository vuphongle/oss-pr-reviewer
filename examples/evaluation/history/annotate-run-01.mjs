// Apply the independent judgments documented in run-01/README.md to its four unmatched claims.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const [arm, split] = process.argv.slice(2);
if (!['base', 'candidate'].includes(arm) || !['development', 'held-out'].includes(split)) {
  throw new Error('Expected base or candidate followed by development or held-out.');
}
const path = new URL(`./run-01/${arm}-${split}.json`, import.meta.url);
const rows = JSON.parse(readFileSync(path, 'utf8'));
const judgments = {
  'base/8/1/src/action/output.ts/8': {
    kind: 'unsupported',
    evidence: 'No path from credentials to the report was demonstrated.',
  },
  'base/8/2/tests/action.test.ts/40': {
    kind: 'verifiedNovel',
    evidence: 'Strict compilation confirmed the missing event field at line 45. See #61.',
  },
  'candidate/4/2/src/cli/index.ts/39': {
    kind: 'verifiedNovel',
    evidence: 'An empty argument suppressed a critical finding in the filter probe. See #64.',
  },
  'candidate/23/2/src/cli/commands/review.ts/33': {
    kind: 'verifiedNovel',
    evidence: 'The injected provider probe failed at the OpenAI key check on the original head.',
  },
};
for (const row of rows) {
  for (const finding of row.findings ?? []) {
    if (finding.id !== null) continue;
    const key = [arm, row.pr, row.repeat, finding.file, finding.line].join('/');
    if (!Object.hasOwn(judgments, key)) throw new Error('Unknown run-01 claim.');
    finding.assessment = judgments[key];
  }
}
process.stdout.write(JSON.stringify(rows, null, 2) + '\n');

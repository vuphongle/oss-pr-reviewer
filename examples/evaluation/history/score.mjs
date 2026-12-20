// Score one adjudicated split offline. Never infer a diagnosis from generated text.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { z } from 'zod';

import { keyOf, record, score } from './scoring.mjs';

function readRecords(path) {
  let input;
  try {
    input = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Could not read results as JSON.');
  }
  const data = z.array(record).safeParse(input);
  if (!data.success) throw new Error('Invalid adjudication records. Check the history README.');
  return data.data;
}

const [split, path, candidatePath] = process.argv.slice(2);
if (
  ![4, 5].includes(process.argv.length) ||
  !['development', 'held-out', 'localization'].includes(split)
) {
  throw new Error(
    'Expected development, held-out or localization followed by one or two results files.',
  );
}
const manifest = split === 'localization' ? '../localization/cases.json' : './' + split + '.json';
const cases = JSON.parse(readFileSync(new URL(manifest, import.meta.url), 'utf8'));
const baseline = readRecords(path);
const before = score(cases, baseline);
let result = { split, ...before };
if (candidatePath !== undefined) {
  const candidate = readRecords(candidatePath);
  const after = score(cases, candidate);
  // Both inputs have passed full validation, including rows outside the intersection.
  const complete = (row) => !('error' in row);
  const keys = new Set(baseline.filter(complete).map(keyOf));
  const pairedKeys = new Set(
    candidate
      .filter(complete)
      .map(keyOf)
      .filter((key) => keys.has(key)),
  );
  result = {
    split,
    baseline: before,
    candidate: after,
    paired: {
      baseline: score(cases, baseline, pairedKeys),
      candidate: score(cases, candidate, pairedKeys),
    },
  };
}
process.stdout.write(JSON.stringify(result, null, 2) + '\n');

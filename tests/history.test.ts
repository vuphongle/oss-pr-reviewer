import { URL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { z } from 'zod';

const sha = z.string().regex(/^[0-9a-f]{40}$/);
const cases = z.array(
  z.object({
    pr: z.number().int().positive(),
    base: sha,
    head: sha,
    title: z.string().min(1),
    fileCount: z.number().int().positive().max(100),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    evidence: z.string().min(1),
    expected: z.array(
      z.object({
        id: z.string().min(1),
        fix: sha,
        anchors: z
          .record(z.string().min(1), z.array(z.number().int().positive()).min(1))
          .refine((x) => Object.keys(x).length > 0),
      }),
    ),
  }),
);

it('keeps historical regressions and their fixes isolated from the other split', async () => {
  const heads = new Set<string>();
  const numbers = new Set<number>();
  const digests = new Set<string>();
  const labels = new Set<string>();
  const revisions = [];
  for (const split of ['development', 'held-out']) {
    const data = JSON.parse(
      await readFile(
        new URL('../examples/evaluation/history/' + split + '.json', import.meta.url),
        'utf8',
      ),
    );
    const rows = cases.parse(data);
    expect(rows.some((r) => r.expected.length === 0)).toBe(true);
    expect(rows.some((r) => r.expected.length > 0)).toBe(true);
    const commits = new Set<string>();
    for (const row of rows) {
      expect(numbers.has(row.pr)).toBe(false);
      expect(heads.has(row.head)).toBe(false);
      expect(digests.has(row.sha256)).toBe(false);
      numbers.add(row.pr);
      heads.add(row.head);
      digests.add(row.sha256);
      commits.add(row.head);
      for (const issue of row.expected) {
        expect(labels.has(issue.id)).toBe(false);
        labels.add(issue.id);
        commits.add(issue.fix);
      }
    }
    revisions.push(commits);
  }
  for (const sha of revisions[0]) expect(revisions[1].has(sha)).toBe(false);
});

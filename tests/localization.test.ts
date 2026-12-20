import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { expect, it } from 'vitest';

type Case = {
  pr: number;
  owner: string;
  repository: string;
  upstreamPr: number;
  path: string;
  title: string;
  base: string;
  head: string;
  reverse: boolean;
  sha256: string;
  expected: { fix: string; anchors: Record<string, number[]> }[];
};

it('pairs each derived regression with the same fix and neutral title in the other direction', () => {
  const file = new URL('../examples/evaluation/localization/cases.json', import.meta.url);
  const cases: Case[] = JSON.parse(readFileSync(file, 'utf8'));
  const positives = cases.filter((row) => row.reverse);
  expect(new Set(positives.map((row) => row.owner + '/' + row.repository)).size).toBeGreaterThan(1);
  expect(new Set(cases.map((row) => row.pr)).size).toBe(cases.length);
  expect(new Set(cases.map((row) => row.sha256)).size).toBe(cases.length);
  expect(positives.length * 2).toBe(cases.length);
  for (const row of positives) {
    const { owner, repository, upstreamPr, path, title, head, base } = row;
    expect(row.expected.length).toBeGreaterThan(0);
    for (const target of row.expected) {
      expect(target.fix).toBe(base);
      expect(target.anchors[path].length).toBeGreaterThan(0);
    }
    expect(cases).toContainEqual(
      expect.objectContaining({
        owner,
        repository,
        upstreamPr,
        path,
        title,
        base: head,
        head: base,
        reverse: false,
        expected: [],
      }),
    );
  }
});

it('scores the archived pairs without conflating missing diagnoses with improved line targeting', () => {
  const folder = 'examples/evaluation/localization/run-01';
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [
        'examples/evaluation/history/score.mjs',
        'localization',
        folder + '/base.json',
        folder + '/candidate.json',
      ],
      { encoding: 'utf8' },
    ),
  );
  expect(result.paired.baseline).toMatchObject({
    diagnosisMatches: 4,
    lineMatches: 3,
    truePositives: 3,
  });
  expect(result.paired.candidate).toMatchObject({
    diagnosisMatches: 3,
    lineMatches: 3,
    truePositives: 3,
  });
});

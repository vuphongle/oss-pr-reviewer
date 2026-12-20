import type { ReviewFinding, Severity } from '../types.js';

export const severityOrder: Record<Severity, number> = {
  unknown: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function filterFindings(findings: ReviewFinding[], minimum: Severity): ReviewFinding[] {
  return findings.filter((finding) => severityOrder[finding.severity] >= severityOrder[minimum]);
}

export function deduplicateFindings(findings: ReviewFinding[]): ReviewFinding[] {
  const strongest = new Map<string, ReviewFinding>();
  for (const finding of findings) {
    const key = JSON.stringify([
      finding.file,
      finding.line,
      finding.diffSide,
      finding.title.toLowerCase(),
      finding.category,
    ]);
    const previous = strongest.get(key);
    if (!previous || severityOrder[finding.severity] > severityOrder[previous.severity]) {
      strongest.set(key, finding);
    }
  }
  return [...strongest.values()];
}

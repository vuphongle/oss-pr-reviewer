import type { ReviewReportData } from '../types.js';

export function renderJson(data: ReviewReportData): string {
  // Keep legacy JSON keys. Partial coverage appears in the summary, counts and skipped files.
  const report = { ...data };
  delete report.failedBatchCount;
  return `${JSON.stringify(report, null, 2)}\n`;
}

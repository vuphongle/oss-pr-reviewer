import type { PullRequest, ReviewResult } from '../types.js';
import type { ReviewBatch, ReviewBudget } from '../review/batching.js';
import type { ReviewRule } from '../config/repository.js';

export interface ReviewInput {
  pullRequest: PullRequest;
  batch: ReviewBatch;
  batchNumber?: number;
  otherPaths?: string[];
  reviewRules?: ReviewRule[];
  reviewBudget?: ReviewBudget;
}

export interface ReviewProvider {
  review(input: ReviewInput): Promise<ReviewResult>;
}

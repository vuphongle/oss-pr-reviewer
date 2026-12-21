import { z } from 'zod';
import { buildReviewPrompt, REVIEW_SYSTEM_PROMPT } from '../review/prompt.js';
import { parseJsonReviewResponse } from '../review/schema.js';
import type { ReviewInput } from './provider.js';
import { ProviderError } from './errors.js';

export function chatMessages(input: ReviewInput) {
  return [
    { role: 'system' as const, content: REVIEW_SYSTEM_PROMPT },
    {
      role: 'user' as const,
      content: buildReviewPrompt(
        input.pullRequest,
        input.batch,
        input.reviewRules,
        input.reviewBudget,
        input.otherPaths,
      ),
    },
  ];
}

const completion = z.object({
  choices: z.array(
    z.object({
      finish_reason: z.string().optional(),
      message: z
        .object({
          content: z.string().nullable().optional(),
          refusal: z.string().nullable().optional(),
        })
        .optional(),
    }),
  ),
});

export function parseCompletion(value: unknown, requireStop = true) {
  const parsed = completion.safeParse(value);
  const choice = parsed.success && parsed.data.choices[0];
  if (!choice)
    throw new ProviderError('invalid_response', 'AI review response has no valid completion.');
  if (choice.finish_reason === 'length') {
    throw new ProviderError(
      'output_truncated',
      'AI review response exceeded the output token limit. Reduce the batch size or raise --max-completion-tokens.',
    );
  }
  if (choice.message?.refusal || choice.finish_reason === 'content_filter') {
    throw new ProviderError(
      'refused',
      'AI review response was refused or blocked by the provider.',
    );
  }
  if ((requireStop || choice.finish_reason !== undefined) && choice.finish_reason !== 'stop') {
    throw new ProviderError('invalid_response', 'AI review response did not complete normally.');
  }
  return parseReviewText(choice.message?.content);
}

export function parseReviewText(content?: string | null) {
  if (!content?.trim())
    throw new ProviderError('invalid_response', 'AI review response was empty.');
  try {
    return parseJsonReviewResponse(content);
  } catch (error) {
    // Schema issue messages can include arbitrary model output.
    throw new ProviderError(
      'invalid_response',
      error instanceof Error && error.message.includes('not valid JSON')
        ? 'AI review response was not valid JSON.'
        : 'AI review response failed schema validation.',
    );
  }
}

import { describe, expect, it, vi } from 'vitest';
import { createReviewProvider } from '../src/ai/factory.js';
import { OpenAiReviewProvider } from '../src/ai/client.js';
import { executeReview } from '../src/cli/commands/review.js';
import { resolveProviderSettings } from '../src/config/provider.js';
import { pullRequestFixture, resultFixture } from './fixtures.js';

describe('provider selection', () => {
  it('preserves the OpenAI default and rejects unknown adapters before GitHub', async () => {
    expect(createReviewProvider({}, { openaiApiKey: 'test' })).toBeInstanceOf(OpenAiReviewProvider);
    const github = { getPullRequest: vi.fn(), getFileAtRef: vi.fn() };
    await expect(
      executeReview({ repo: 'a/b', pr: '1', providerName: 'unknown', github }),
    ).rejects.toThrow(/Unsupported provider/);
    expect(github.getPullRequest).not.toHaveBeenCalled();
  });

  it('runs an injected provider with no AI credentials', async () => {
    vi.stubEnv('OPENAI_API_KEY', undefined);
    vi.stubEnv('OSS_PR_REVIEWER_API_KEY', undefined);
    try {
      const github = {
        getPullRequest: async () => pullRequestFixture,
        getFileAtRef: async () => undefined,
      };
      const provider = { review: async () => resultFixture() };
      expect(await executeReview({ repo: 'a/b', pr: '1', provider, github })).toContain(
        resultFixture().summary,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gives explicit options precedence over environment values', () => {
    expect(
      resolveProviderSettings(
        { model: 'explicit' },
        { OSS_PR_REVIEWER_MODEL: 'other', OSS_PR_REVIEWER_PROVIDER: 'openai-compatible' },
      ),
    ).toMatchObject({ model: 'explicit', providerName: 'openai-compatible' });
  });

  it('does not reuse a gateway profile after an explicit adapter switch', () => {
    expect(
      resolveProviderSettings(
        { providerName: 'openai' },
        {
          OSS_PR_REVIEWER_PROVIDER: 'openai-compatible',
          OSS_PR_REVIEWER_MODEL: 'gateway/model',
          OSS_PR_REVIEWER_BASE_URL: 'https://example.test/v1',
        },
      ),
    ).toEqual({ providerName: 'openai' });
  });
});

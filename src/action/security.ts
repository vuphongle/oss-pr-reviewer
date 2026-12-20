import { DEFAULT_PROVIDER } from '../ai/factory.js';
import type { ActionEnvironment } from './inputs.js';

export function assertActionCredentialsAvailable(
  event: { isFork: boolean | undefined },
  environment: ActionEnvironment,
): void {
  if (event.isFork === false) return;
  if (event.isFork === undefined && environment.ACTION_AUTH_MODE?.trim() === 'none') {
    throw new Error('Unauthenticated review requires a verified same-repository pull request.');
  }
  if (event.isFork === undefined) return;
  const provider = environment.ACTION_PROVIDER?.trim() || DEFAULT_PROVIDER;
  const key =
    provider === DEFAULT_PROVIDER ? environment.OPENAI_API_KEY : environment.ACTION_API_KEY;
  if (!key?.trim() || environment.ACTION_AUTH_MODE?.trim() === 'none') {
    throw new Error(
      'A provider secret is required for this fork pull request. GitHub does not expose repository secrets to pull_request workflows from forks.',
    );
  }
}

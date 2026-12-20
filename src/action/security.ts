import { providerCredential } from '../ai/factory.js';
import { actionCredentials, type ActionEnvironment } from './inputs.js';

export function assertActionCredentialsAvailable(
  event: { isFork: boolean | undefined },
  environment: ActionEnvironment,
): void {
  if (event.isFork === false) return;
  if (event.isFork === undefined && environment.ACTION_AUTH_MODE?.trim() === 'none') {
    throw new Error('Unauthenticated review requires a verified same-repository pull request.');
  }
  if (event.isFork === undefined) return;
  const key = providerCredential(
    environment.ACTION_PROVIDER?.trim() || undefined,
    actionCredentials(environment),
  );
  if (!key?.trim() || environment.ACTION_AUTH_MODE?.trim() === 'none') {
    throw new Error(
      'A provider secret is required for this fork pull request. GitHub does not expose repository secrets to pull_request workflows from forks.',
    );
  }
}

import type { AuthOptions } from './auth-settings';

export function registrationAllowed(settings: AuthOptions, email: string): boolean {
  if (settings.mode !== 'auth-production') return true;
  return (
    settings.production?.registration === 'open' ||
    (settings.production?.registration === 'allowlist' &&
      settings.production.betaEmails.includes(email.trim().toLowerCase()))
  );
}

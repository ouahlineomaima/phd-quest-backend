import { createECDH } from 'node:crypto';
export interface NotificationOptions {
  emailEnabled: boolean;
  pushEnabled: boolean;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
}
export function notificationSettings(env: Record<string, unknown>): NotificationOptions {
  const read = (key: string, fallback = '') => {
    const value = env[key] ?? fallback;
    if (typeof value !== 'string') throw Error('Invalid notification configuration type.');
    return value;
  };
  const enabled = read('NOTIFICATIONS_PUSH_ENABLED', 'false');
  const email = read('NOTIFICATIONS_EMAIL_ENABLED', 'false');
  if (!['true', 'false'].includes(email))
    throw new Error('NOTIFICATIONS_EMAIL_ENABLED must be true or false.');
  if (!['true', 'false'].includes(enabled))
    throw new Error('NOTIFICATIONS_PUSH_ENABLED must be true or false.');
  const value = {
    emailEnabled: email === 'true',
    pushEnabled: enabled === 'true',
    vapidPublicKey: read('NOTIFICATIONS_VAPID_PUBLIC_KEY'),
    vapidPrivateKey: read('NOTIFICATIONS_VAPID_PRIVATE_KEY'),
    vapidSubject: read('NOTIFICATIONS_VAPID_SUBJECT'),
  };
  // The staged security-off runtime has no BudgetedEmail wrapper. Never let
  // optional production delivery bypass rolling reservations in that mode.
  if (
    env.APP_RUNTIME_MODE === 'auth-production' &&
    value.emailEnabled &&
    env.AUTH_SECURITY_MODE !== 'enforce'
  )
    throw new Error('Production notification email requires enforced email budgets.');
  if (
    value.pushEnabled &&
    (!/^[A-Za-z0-9_-]{87}$/.test(value.vapidPublicKey) ||
      !/^[A-Za-z0-9_-]{43}$/.test(value.vapidPrivateKey) ||
      !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.vapidSubject))
  )
    throw new Error('Valid independent VAPID configuration is required for Web Push.');
  if (value.pushEnabled) {
    try {
      const pair = createECDH('prime256v1');
      pair.setPrivateKey(Buffer.from(value.vapidPrivateKey, 'base64url'));
      if (!pair.getPublicKey().equals(Buffer.from(value.vapidPublicKey, 'base64url')))
        throw Error();
    } catch {
      throw new Error('VAPID public/private keys must form a valid P-256 key pair.');
    }
  }
  return value;
}

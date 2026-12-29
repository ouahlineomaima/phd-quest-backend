import { Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { securitySettings } from './security-settings';
import { notificationSettings } from '../modules/notifications/business/services/notification-settings';
import type { NotificationOptions } from '../modules/notifications/business/services/notification-settings';
import type { SecurityOptions } from './security-settings';
import { realtimeSettings } from '../modules/realtime/business/services/realtime-settings';
import type { RealtimeOptions } from '../modules/realtime/business/services/realtime-settings';

export const DAY = 86400000;
export const SESSION_IDLE = 7 * DAY;
export const SESSION_ABSOLUTE = 30 * DAY;
export const SESSION_TOUCH = 15 * 60000;
export const RECENT_AUTH = 5 * 60000;
export type AuthMode = 'auth-dev' | 'auth-test' | 'auth-production';
export const RATE_DEFAULTS = {
  flow: [60, 0, 15],
  register: [10, 3, 60],
  login: [40, 10, 15],
  verify: [30, 0, 15],
  resend: [10, 3, 60],
  forgot: [10, 3, 60],
  reset: [20, 0, 15],
  google: [30, 0, 15],
  callback: [60, 0, 15],
  link: [10, 10, 15],
  session: [120, 120, 15],
  identity: [120, 30, 5],
  session_management: [120, 30, 5],
  read: [1000, 250, 5],
  write: [300, 60, 5],
  heavy_read: [60, 12, 5],
  heavy_write: [30, 6, 5],
  reauthenticate: [20, 10, 15],
} as const;
export type RateAction = keyof typeof RATE_DEFAULTS;
export interface AuthOptions {
  notifications: NotificationOptions;
  realtime: RealtimeOptions;
  security: SecurityOptions;
  mode: AuthMode;
  uri: string;
  database: string;
  port: number;
  origin: string;
  origins: readonly string[];
  secureCookies: boolean;
  encryptionKey: string;
  rateKey: string;
  emailProvider: 'memory' | 'mailpit' | 'resend';
  resend?: { apiKey: string; testRecipient?: string };
  production?: {
    databaseId: string;
    proxySecret: string;
    registration: 'closed' | 'allowlist' | 'open';
    betaEmails: readonly string[];
  };
  smtpHost: string;
  smtpPort: number;
  emailFrom: string;
  testOwner?: string;
  google: null | { clientId: string; secret: string; redirect: string; issuer: string };
  rateLimits: Record<RateAction, { ip: number; account: number; windowMs: number }>;
}
function setting(value: unknown): string {
  if (typeof value !== 'string') return fail();
  return value;
}
function fail(): never {
  throw new Error(
    'Invalid authentication configuration. Check mode, isolated database, origins, secrets and provider settings.',
  );
}
function localUrl(input: unknown): URL {
  try {
    const url = new URL(setting(input));
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username ||
      url.password
    )
      fail();
    return url;
  } catch {
    return fail();
  }
}
export function validateAuthEnvironment(env: Record<string, unknown>): AuthOptions {
  const mode = env.APP_RUNTIME_MODE;
  const production = mode === 'auth-production';
  if (!['auth-dev', 'auth-test', 'auth-production'].includes(setting(mode))) fail();
  if (env.NODE_ENV !== (production ? 'production' : mode === 'auth-test' ? 'test' : 'development'))
    fail();
  let uri: URL;
  try {
    uri = new URL(setting(env.AUTH_MONGODB_URI));
  } catch {
    return fail();
  }
  const database = decodeURIComponent(uri.pathname.slice(1));
  // Explicit local UX fixtures use their own database and never inherit live providers.
  const uxDemo = env.AUTH_UX_DEMO === '1';
  const socialAcceptance = env.AUTH_SOCIAL_ACCEPTANCE === '1';
  if (env.AUTH_SOCIAL_ACCEPTANCE !== undefined && !socialAcceptance) fail();
  if (
    socialAcceptance &&
    (uxDemo ||
      mode !== 'auth-dev' ||
      env.AUTH_MONGODB_URI !==
        'mongodb://127.0.0.1:27017/phd_quest_social_acceptance?replicaSet=rs0&directConnection=true' ||
      env.AUTH_PORT !== '3000' ||
      env.AUTH_PUBLIC_ORIGIN !== 'http://localhost:4200' ||
      env.AUTH_ALLOWED_ORIGINS !== 'http://localhost:4200' ||
      env.AUTH_EMAIL_PROVIDER !== 'mailpit' ||
      env.AUTH_SMTP_HOST !== '127.0.0.1' ||
      env.AUTH_SMTP_PORT !== '1025' ||
      env.AUTH_GOOGLE_CLIENT_ID ||
      env.AUTH_GOOGLE_CLIENT_SECRET ||
      env.AUTH_OIDC_TEST_ISSUER ||
      env.AUTH_TEST_OWNER ||
      env.AUTH_RESEND_API_KEY ||
      env.AUTH_DATABASE_ID ||
      env.AUTH_PROXY_SECRET)
  )
    fail();
  if (env.AUTH_UX_DEMO !== undefined && !uxDemo) fail();
  if (
    uxDemo &&
    (mode !== 'auth-dev' ||
      env.AUTH_MONGODB_URI !==
        'mongodb://127.0.0.1:27017/phd_quest_ux_demo?replicaSet=rs0&directConnection=true' ||
      env.AUTH_PORT !== '3000' ||
      env.AUTH_PUBLIC_ORIGIN !== 'http://localhost:4200' ||
      env.AUTH_ALLOWED_ORIGINS !== 'http://localhost:4200' ||
      env.AUTH_EMAIL_PROVIDER !== 'memory' ||
      env.AUTH_GOOGLE_CLIENT_ID ||
      env.AUTH_GOOGLE_CLIENT_SECRET ||
      env.AUTH_OIDC_TEST_ISSUER ||
      env.AUTH_TEST_OWNER ||
      env.AUTH_RESEND_API_KEY ||
      env.AUTH_DATABASE_ID ||
      env.AUTH_PROXY_SECRET)
  )
    fail();
  if (
    !['mongodb:', 'mongodb+srv:'].includes(uri.protocol) ||
    (!production && !['localhost', '127.0.0.1', 'mongodb'].includes(uri.hostname)) ||
    uri.searchParams.has('dbName')
  )
    fail();
  if (
    production &&
    (uri.protocol !== 'mongodb+srv:' ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.mongodb\.net$/.test(uri.hostname) ||
      !uri.username ||
      !uri.password ||
      uri.hash ||
      database !== 'phd_quest_auth_production' ||
      [...uri.searchParams.keys()].some((key) => !['retryWrites', 'w', 'appName'].includes(key)) ||
      uri.searchParams.get('retryWrites') !== 'true' ||
      uri.searchParams.get('w') !== 'majority' ||
      [...uri.searchParams.keys()].some((key) => uri.searchParams.getAll(key).length !== 1) ||
      env.AUTH_TEST_OWNER ||
      env.AUTH_OIDC_TEST_ISSUER ||
      env.AUTH_PORT ||
      env.MONGODB_URI ||
      env.CORS_ORIGINS ||
      env.AUTH_SMTP_HOST ||
      env.AUTH_SMTP_PORT)
  )
    fail();
  if (
    production
      ? database !== 'phd_quest_auth_production'
      : mode === 'auth-dev'
        ? database !==
          (uxDemo
            ? 'phd_quest_ux_demo'
            : socialAcceptance
              ? 'phd_quest_social_acceptance'
              : 'phd_quest_auth_dev')
        : !/^phd_quest_auth_test_[a-f0-9]{32}$/.test(database)
  )
    fail();
  if (mode === 'auth-test' && !/^[a-f0-9-]{36}$/.test(setting(env.AUTH_TEST_OWNER))) fail();
  const port = Number(
    production ? (env.PORT ?? 10000) : (env.AUTH_PORT ?? (mode === 'auth-dev' ? 3000 : 3100)),
  );
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    [4200, 4300, 27017, ...(production ? [3000, 3100, 18012, 18013, 19099] : [])].includes(port) ||
    (mode === 'auth-test' && port === 3000)
  )
    fail();
  const defaultOrigin = mode === 'auth-dev' ? 'http://localhost:4200' : 'http://localhost:3100';
  const origin = production
    ? new URL(setting(env.AUTH_PUBLIC_ORIGIN))
    : localUrl(env.AUTH_PUBLIC_ORIGIN ?? defaultOrigin);
  if (
    production &&
    !/^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.pages\.dev$/.test(setting(env.AUTH_PUBLIC_ORIGIN))
  )
    fail();
  if (origin.origin !== setting(env.AUTH_PUBLIC_ORIGIN ?? defaultOrigin)) fail();
  const origins = setting(env.AUTH_ALLOWED_ORIGINS ?? origin.origin)
    .split(',')
    .map((s) => s.trim());
  if (
    !origins.length ||
    (production
      ? origins.length !== 1 || origins[0] !== origin.origin
      : origins.some((value) => localUrl(value).origin !== value))
  )
    fail();
  const encryptionKey = setting(env.AUTH_ENCRYPTION_KEY ?? ''),
    rateKey = setting(env.AUTH_RATE_KEY ?? '');
  if (
    !/^[a-f0-9]{64}$/.test(encryptionKey) ||
    !/^[a-f0-9]{64}$/.test(rateKey) ||
    encryptionKey === rateKey ||
    /^([a-f0-9])\1+$/.test(encryptionKey) ||
    /^([a-f0-9])\1+$/.test(rateKey)
  )
    fail();
  const emailProvider = env.AUTH_EMAIL_PROVIDER ?? (mode === 'auth-test' ? 'memory' : 'mailpit');
  if (
    production
      ? emailProvider !== 'resend'
      : mode === 'auth-test' || uxDemo
        ? emailProvider !== 'memory'
        : emailProvider !== 'mailpit' && emailProvider !== 'resend'
  )
    fail();
  const smtpHost = setting(env.AUTH_SMTP_HOST ?? 'localhost'),
    smtpPort = Number(env.AUTH_SMTP_PORT ?? 1025);
  if (
    !['localhost', '127.0.0.1', 'mailpit'].includes(smtpHost) ||
    !Number.isInteger(smtpPort) ||
    smtpPort < 1 ||
    smtpPort > 65535
  )
    fail();
  const emailFrom = setting(env.AUTH_EMAIL_FROM ?? 'accounts@phd-quest.test');
  if (/\r|\n/.test(emailFrom) || !isEmail(emailFrom.match(/<([^>]+)>$/)?.[1] ?? emailFrom)) fail();
  let resend: AuthOptions['resend'];
  if (emailProvider === 'resend') {
    const apiKey = setting(env.AUTH_RESEND_API_KEY ?? ''),
      testRecipient = setting(env.AUTH_RESEND_TEST_RECIPIENT ?? '');
    if (
      !env.AUTH_EMAIL_FROM ||
      apiKey.length < 16 ||
      apiKey.length > 512 ||
      /\s/.test(apiKey) ||
      testRecipient.length > 254 ||
      ((!production || testRecipient !== '') && !isEmail(testRecipient)) ||
      /\s/.test(testRecipient)
    )
      fail();
    resend = { apiKey, ...(testRecipient ? { testRecipient: testRecipient.toLowerCase() } : {}) };
  }
  const clientId = setting(env.AUTH_GOOGLE_CLIENT_ID ?? ''),
    secret = setting(env.AUTH_GOOGLE_CLIENT_SECRET ?? '');
  const redirect = setting(
    env.AUTH_GOOGLE_REDIRECT_URI ?? origin.origin + '/api/auth/google/callback',
  );
  if (
    !!clientId !== !!secret ||
    (clientId && redirect !== origin.origin + '/api/auth/google/callback')
  )
    fail();
  if (env.AUTH_OIDC_TEST_ISSUER && mode !== 'auth-test') fail();
  let productionOptions: AuthOptions['production'];
  if (production) {
    const proxySecret = setting(env.AUTH_PROXY_SECRET ?? '');
    const databaseId = setting(env.AUTH_DATABASE_ID ?? '');
    const registration = setting(env.AUTH_REGISTRATION_MODE ?? '');
    const raw = setting(env.AUTH_BETA_EMAILS ?? '');
    const betaEmails = raw ? raw.split(',').map((email) => email.trim().toLowerCase()) : [];
    if (
      !/^[a-f0-9]{64}$/.test(proxySecret) ||
      /^([a-f0-9])\1+$/.test(proxySecret) ||
      [rateKey, encryptionKey].includes(proxySecret) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(databaseId) ||
      !['closed', 'allowlist', 'open'].includes(registration) ||
      betaEmails.length > 50 ||
      new Set(betaEmails).size !== betaEmails.length ||
      betaEmails.some((email) => !isEmail(email) || /\s/.test(email)) ||
      (registration === 'allowlist' ? betaEmails.length === 0 : betaEmails.length !== 0)
    )
      fail();
    if (
      (emailFrom.match(/<([^>]+)>$/)?.[1] ?? emailFrom).toLowerCase().endsWith('@resend.dev') &&
      ((emailFrom.match(/<([^>]+)>$/)?.[1] ?? emailFrom).toLowerCase() !==
        'onboarding@resend.dev' ||
        !resend?.testRecipient ||
        registration !== 'allowlist' ||
        betaEmails.length !== 1 ||
        betaEmails[0] !== resend.testRecipient)
    )
      fail();
    if (resend?.testRecipient && betaEmails.some((email) => email !== resend.testRecipient)) fail();
    // Open admission must not silently strand new accounts behind a test-only mail restriction.
    if (registration === 'open' && resend?.testRecipient) fail();
    productionOptions = {
      proxySecret,
      databaseId,
      registration: registration as 'closed' | 'allowlist' | 'open',
      betaEmails,
    };
  }
  const issuer = env.AUTH_OIDC_TEST_ISSUER
    ? localUrl(env.AUTH_OIDC_TEST_ISSUER).href.replace(/\/$/, '')
    : 'https://accounts.google.com';
  const rateLimits = Object.fromEntries(
    Object.entries(RATE_DEFAULTS).map(([action, [ip, account, minutes]]) => {
      const ipLimit = Number(env['AUTH_RATE_' + action.toUpperCase() + '_IP'] ?? ip),
        accountLimit = Number(env['AUTH_RATE_' + action.toUpperCase() + '_ACCOUNT'] ?? account);
      if (
        !Number.isInteger(ipLimit) ||
        ipLimit < 1 ||
        ipLimit > 1000 ||
        !Number.isInteger(accountLimit) ||
        accountLimit <
          ([
            'identity',
            'session_management',
            'read',
            'write',
            'heavy_read',
            'heavy_write',
          ].includes(action)
            ? 1
            : 0) ||
        accountLimit > 1000
      )
        fail();
      return [action, { ip: ipLimit, account: accountLimit, windowMs: minutes * 60000 }];
    }),
  ) as AuthOptions['rateLimits'];
  return {
    notifications: notificationSettings(env),
    realtime: realtimeSettings(env),
    security: securitySettings(env, String(mode), origin.origin),
    mode: mode as AuthMode,
    uri: setting(env.AUTH_MONGODB_URI),
    database,
    port,
    origin: origin.origin,
    origins,
    secureCookies: origin.protocol === 'https:',
    encryptionKey,
    rateKey,
    emailProvider: emailProvider as AuthOptions['emailProvider'],
    ...(resend ? { resend } : {}),
    ...(productionOptions ? { production: productionOptions } : {}),
    smtpHost,
    smtpPort,
    emailFrom,
    testOwner: mode === 'auth-test' ? setting(env.AUTH_TEST_OWNER) : undefined,
    google: clientId ? { clientId, secret, redirect, issuer } : null,
    rateLimits,
  };
}
@Injectable()
export class AuthSettings {
  constructor(readonly value: AuthOptions) {}
}
@Injectable()
export class AuthClock {
  now(): Date {
    return new Date();
  }
}

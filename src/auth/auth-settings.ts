import { Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';

export const DAY = 86400000;
export const SESSION_IDLE = 7 * DAY;
export const SESSION_ABSOLUTE = 30 * DAY;
export const SESSION_TOUCH = 15 * 60000;
export const RECENT_AUTH = 5 * 60000;
export type AuthMode = 'auth-dev' | 'auth-test';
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
  reauthenticate: [20, 10, 15],
} as const;
export type RateAction = keyof typeof RATE_DEFAULTS;
export interface AuthOptions {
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
  resend?: { apiKey: string; testRecipient: string };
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
  if (env.NODE_ENV === 'production' || !['auth-dev', 'auth-test'].includes(setting(mode))) fail();
  if (mode === 'auth-test' ? env.NODE_ENV !== 'test' : env.NODE_ENV !== 'development') fail();
  let uri: URL;
  try {
    uri = new URL(setting(env.AUTH_MONGODB_URI));
  } catch {
    return fail();
  }
  const database = decodeURIComponent(uri.pathname.slice(1));
  if (
    !['mongodb:', 'mongodb+srv:'].includes(uri.protocol) ||
    !['localhost', '127.0.0.1', 'mongodb'].includes(uri.hostname) ||
    uri.searchParams.has('dbName')
  )
    fail();
  if (
    mode === 'auth-dev'
      ? database !== 'phd_quest_auth_dev'
      : !/^phd_quest_auth_test_[a-f0-9]{32}$/.test(database)
  )
    fail();
  if (mode === 'auth-test' && !/^[a-f0-9-]{36}$/.test(setting(env.AUTH_TEST_OWNER))) fail();
  const port = Number(env.AUTH_PORT ?? (mode === 'auth-dev' ? 3000 : 3100));
  if (
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    [4200, 4300, 27017].includes(port) ||
    (mode === 'auth-test' && port === 3000)
  )
    fail();
  const defaultOrigin = mode === 'auth-dev' ? 'http://localhost:4200' : 'http://localhost:3100';
  const origin = localUrl(env.AUTH_PUBLIC_ORIGIN ?? defaultOrigin);
  if (origin.origin !== setting(env.AUTH_PUBLIC_ORIGIN ?? defaultOrigin)) fail();
  const origins = setting(env.AUTH_ALLOWED_ORIGINS ?? origin.origin)
    .split(',')
    .map((s) => s.trim());
  if (!origins.length || origins.some((value) => localUrl(value).origin !== value)) fail();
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
    mode === 'auth-test'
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
      !isEmail(testRecipient) ||
      /\s/.test(testRecipient)
    )
      fail();
    resend = { apiKey, testRecipient: testRecipient.toLowerCase() };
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
        accountLimit < 0 ||
        accountLimit > 1000
      )
        fail();
      return [action, { ip: ipLimit, account: accountLimit, windowMs: minutes * 60000 }];
    }),
  ) as AuthOptions['rateLimits'];
  return {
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

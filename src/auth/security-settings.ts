export interface SecurityOptions {
  mode: 'off' | 'enforce';
  turnstile: {
    mode: 'off' | 'optional' | 'required';
    siteKey: string;
    secret: string;
    hostname: string;
    attempts: number;
  };
  registrationDaily: number;
  registrationAttempts: number;
  registrationConcurrency: number;
  email: {
    daily: number;
    reserved: number;
    normalDaily: number;
    monthly: number;
    normalMonthly: number;
    rollingMigrationApproved: boolean;
    monthStartDay: number;
    monthResetTime: string;
    initialDay: string;
    initialMonth: string;
    dayUsed: number;
    dayNormal: number;
    monthUsed: number;
    monthNormal: number;
  };
  cleanup: { mode: 'disabled' | 'dry-run' | 'enabled'; days: number; batch: number };
}
export function securitySettings(
  env: Record<string, unknown>,
  mode: string,
  origin: string,
): SecurityOptions {
  const fail = (): never => {
    throw new Error(
      'Invalid registration security configuration. Check modes, limits, challenge keys and confirmed usage offsets.',
    );
  };
  const choice = <T extends string>(key: string, values: readonly T[], fallback: T): T => {
    const value = env[key] ?? fallback;
    if (typeof value !== 'string' || !values.includes(value as T)) return fail();
    return value as T;
  };
  const number = (key: string, fallback: number, min: number, max: number) => {
    const raw = env[key] ?? fallback;
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^\d+$/.test(raw))) return fail();
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max) return fail();
    return value;
  };
  const date = (key: string) => {
    const value = env[key] ?? '';
    if (
      typeof value !== 'string' ||
      (value &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          Number.isNaN(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value))
    )
      return fail();
    return value;
  };
  const protection = choice('AUTH_SECURITY_MODE', ['off', 'enforce'], 'off');
  const challenge = choice('AUTH_TURNSTILE_MODE', ['off', 'optional', 'required'], 'off');
  const key = (name: string): string => {
    const value = env[name] ?? '';
    if (typeof value !== 'string') return fail();
    return value;
  };
  const siteKey = key('AUTH_TURNSTILE_SITE_KEY'),
    secret = key('AUTH_TURNSTILE_SECRET_KEY');
  if (
    challenge !== 'off' &&
    (!/^[a-zA-Z0-9_-]{10,100}$/.test(siteKey) || !/^[a-zA-Z0-9_-]{10,200}$/.test(secret))
  )
    fail();
  const testSite = [
    '1x00000000000000000000AA',
    '2x00000000000000000000AB',
    '1x00000000000000000000BB',
    '2x00000000000000000000BB',
    '3x00000000000000000000FF',
  ].includes(siteKey);
  const testSecret = [
    '1x0000000000000000000000000000000AA',
    '2x0000000000000000000000000000000AA',
    '3x0000000000000000000000000000000AA',
  ].includes(secret);
  if (mode === 'auth-production' && challenge !== 'off' && (testSite || testSecret)) fail();
  if (mode !== 'auth-production' && challenge !== 'off' && (!testSite || !testSecret)) fail();
  const email = {
    daily: number('AUTH_EMAIL_DAILY_LIMIT', 80, 1, 100),
    reserved: number('AUTH_EMAIL_AUTH_RESERVED', 50, 0, 100),
    normalDaily: number('AUTH_EMAIL_NORMAL_DAILY_LIMIT', 30, 0, 100),
    monthly: number('AUTH_EMAIL_MONTHLY_LIMIT', 2400, 1, 3000),
    normalMonthly: number('AUTH_EMAIL_NORMAL_MONTHLY_LIMIT', 900, 0, 3000),
    rollingMigrationApproved:
      choice(
        'AUTH_EMAIL_ROLLING_MIGRATION_APPROVED',
        ['true', 'false'],
        mode === 'auth-production' ? 'false' : 'true',
      ) === 'true',
    monthStartDay: number('AUTH_EMAIL_MONTH_START_DAY', 1, 1, 31),
    monthResetTime: key('AUTH_EMAIL_MONTH_RESET_TIME_UTC') || '00:00:00.000',
    initialDay: date('AUTH_EMAIL_INITIAL_DAY'),
    initialMonth: key('AUTH_EMAIL_INITIAL_MONTH_START').includes('T')
      ? ''
      : date('AUTH_EMAIL_INITIAL_MONTH_START'),
    dayUsed: number('AUTH_EMAIL_INITIAL_DAY_USED', 0, 0, 1000000),
    dayNormal: number('AUTH_EMAIL_INITIAL_DAY_NORMAL', 0, 0, 1000000),
    monthUsed: number('AUTH_EMAIL_INITIAL_MONTH_USED', 0, 0, 1000000),
    monthNormal: number('AUTH_EMAIL_INITIAL_MONTH_NORMAL', 0, 0, 1000000),
  };
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}$/.test(email.monthResetTime)) fail();
  const initialMonth = key('AUTH_EMAIL_INITIAL_MONTH_START');
  if (initialMonth.includes('T')) {
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(initialMonth) ||
      !Number.isFinite(Date.parse(initialMonth)) ||
      new Date(initialMonth).toISOString() !== initialMonth
    )
      fail();
    email.initialMonth = initialMonth;
  }
  if (
    email.normalDaily + email.reserved > email.daily ||
    email.normalMonthly > email.monthly ||
    email.dayNormal > email.dayUsed ||
    email.monthNormal > email.monthUsed
  )
    fail();
  if (
    email.initialDay &&
    email.initialMonth &&
    (email.monthUsed < email.dayUsed || email.monthNormal < email.dayNormal)
  )
    fail();
  if (
    mode === 'auth-production' &&
    protection === 'enforce' &&
    (env.AUTH_EMAIL_USAGE_CONFIRMED !== 'true' ||
      !email.initialDay ||
      [
        'AUTH_EMAIL_INITIAL_DAY_USED',
        'AUTH_EMAIL_INITIAL_DAY_NORMAL',
        'AUTH_EMAIL_INITIAL_MONTH_USED',
        'AUTH_EMAIL_INITIAL_MONTH_NORMAL',
      ].some((key) => env[key] === undefined))
  )
    fail();
  const cleanup = {
    mode: choice('AUTH_PENDING_CLEANUP_MODE', ['disabled', 'dry-run', 'enabled'], 'disabled'),
    days: number('AUTH_PENDING_RETENTION_DAYS', 7, 7, 365),
    batch: number('AUTH_PENDING_CLEANUP_BATCH', 5, 1, 20),
  };
  if (cleanup.mode === 'enabled' && protection !== 'enforce') fail();
  return {
    mode: protection,
    turnstile: {
      mode: challenge,
      siteKey,
      secret,
      hostname: new URL(origin).hostname,
      attempts: number('AUTH_TURNSTILE_ATTEMPTS_PER_MINUTE', 120, 1, 1000),
    },
    registrationDaily: number('AUTH_REGISTRATION_DAILY_LIMIT', 20, 1, 1000),
    registrationAttempts: number('AUTH_REGISTRATION_ATTEMPTS_PER_MINUTE', 60, 1, 1000),
    registrationConcurrency: number('AUTH_REGISTRATION_HASH_CONCURRENCY', 2, 1, 8),
    email,
    cleanup,
  };
}

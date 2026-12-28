// Prepared for separately authorized verification; no live provider or database.
const test = require('node:test'),
  assert = require('node:assert/strict');
const { securitySettings } = require('../../dist-auth/auth/security-settings');
const {
  utcDay,
  emailMonth,
} = require('../../dist-auth/modules/auth/business/services/abuse-protection.service');
const {
  TurnstileService,
} = require('../../dist-auth/modules/auth/business/services/turnstile.service');

test('exact recurring email reset preserves anniversary day, milliseconds and legacy identities', () => {
  const time = '20:34:22.041';
  const before = emailMonth(new Date('2026-12-30T20:34:22.040Z'), 30, time);
  assert.equal(before.id, '2026-11-30T20:34:22.041Z');
  assert.equal(before.end.toISOString(), '2026-12-30T20:34:22.041Z');
  for (const at of ['2026-12-30T20:34:22.041Z', '2026-12-30T20:34:22.042Z'])
    assert.equal(emailMonth(new Date(at), 30, time).id, '2026-12-30T20:34:22.041Z');
  assert.equal(
    emailMonth(new Date('2027-02-28T21:00Z'), 30, time).end.toISOString(),
    '2027-03-30T20:34:22.041Z',
  );
  assert.equal(
    emailMonth(new Date('2028-02-29T21:00Z'), 31, time).end.toISOString(),
    '2028-03-31T20:34:22.041Z',
  );
  assert.equal(
    emailMonth(new Date('2026-12-31T22:00Z'), 31, time).end.toISOString(),
    '2027-01-31T20:34:22.041Z',
  );
  assert.equal(emailMonth(new Date('2026-12-10T10:00Z'), 1).id, '2026-12-01');
  const cfg = securitySettings(
    {
      AUTH_EMAIL_MONTH_RESET_TIME_UTC: time,
      AUTH_EMAIL_INITIAL_MONTH_START: '2026-11-30T20:34:22.041Z',
    },
    'auth-test',
    'http://localhost:3199',
  );
  assert.equal(cfg.email.monthResetTime, time);
  assert.equal(cfg.email.initialMonth, '2026-11-30T20:34:22.041Z');
  for (const bad of ['24:00:00.000', '20:34:22', '20:34:22.041Z', 'garbage'])
    assert.throws(() =>
      securitySettings(
        { AUTH_EMAIL_MONTH_RESET_TIME_UTC: bad },
        'auth-test',
        'http://localhost:3199',
      ),
    );
});

test('approved limits, fail-closed modes, test-key restrictions and usage confirmation validate', () => {
  const cfg = securitySettings({}, 'auth-test', 'http://localhost:3199');
  assert.equal(cfg.registrationDaily, 20);
  assert.deepEqual(
    [
      cfg.email.daily,
      cfg.email.reserved,
      cfg.email.normalDaily,
      cfg.email.monthly,
      cfg.email.normalMonthly,
    ],
    [80, 50, 30, 2400, 900],
  );
  assert.equal(cfg.cleanup.days, 7);
  for (const env of [
    { AUTH_SECURITY_MODE: 'unknown' },
    { AUTH_REGISTRATION_DAILY_LIMIT: '0' },
    { AUTH_EMAIL_DAILY_LIMIT: '101' },
    { AUTH_EMAIL_AUTH_RESERVED: '80' },
    { AUTH_EMAIL_NORMAL_MONTHLY_LIMIT: '2500' },
    { AUTH_PENDING_RETENTION_DAYS: '6' },
    { AUTH_PENDING_CLEANUP_MODE: 'enabled' },
    { AUTH_TURNSTILE_MODE: 'required' },
    { AUTH_TURNSTILE_SITE_KEY: {} },
    { AUTH_TURNSTILE_SECRET_KEY: {} },
    { AUTH_EMAIL_INITIAL_DAY: '2026-02-30' },
  ])
    assert.throws(() => securitySettings(env, 'auth-test', 'http://localhost:3199'));
  assert.throws(() =>
    securitySettings(
      { AUTH_SECURITY_MODE: 'enforce' },
      'auth-production',
      'https://phd-quest.pages.dev',
    ),
  );
  assert.throws(() =>
    securitySettings(
      {
        AUTH_TURNSTILE_MODE: 'required',
        AUTH_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
        AUTH_TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
      },
      'auth-production',
      'https://phd-quest.pages.dev',
    ),
  );
});
test('UTC daily and clamped provider-month boundaries handle leap days and year rollover', () => {
  assert.equal(
    utcDay(new Date('2024-02-29T23:59:59Z')).end.toISOString(),
    '2024-03-01T00:00:00.000Z',
  );
  assert.equal(
    utcDay(new Date('2026-12-31T23:59:59Z')).end.toISOString(),
    '2027-01-01T00:00:00.000Z',
  );
  assert.deepEqual(emailMonth(new Date('2024-02-29T12:00:00Z'), 31), {
    id: '2024-02-29',
    end: new Date('2024-03-31T00:00:00Z'),
  });
  assert.equal(emailMonth(new Date('2026-12-05T12:00:00Z'), 12).id, '2026-11-12');
});
function challenge(response, mode = 'required') {
  const now = new Date('2026-12-12T12:00:00Z'),
    spent = new Set(),
    counts = [];
  const settings = {
    value: {
      security: {
        turnstile: {
          mode,
          hostname: 'localhost',
          secret: 'mock-only',
          siteKey: 'mock-only',
          attempts: 120,
        },
      },
    },
  };
  const repo = {
    clock: { now: () => now },
    transaction: async (work) => work({}),
    bucket: async () => {},
    records: {
      updateOne: async () => ({ modifiedCount: 1 }),
      insertOne: async (row) => {
        if (spent.has(row._id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
        spent.add(row._id);
      },
    },
  };
  const protection = {
    digest: (value) => 'hashed-' + value,
    count: async (event) => counts.push(event),
  };
  let requests = 0;
  const service = new TurnstileService(settings, repo, protection, async () => {
    requests++;
    if (response instanceof Error) throw response;
    return new Response(JSON.stringify(response), { status: 200 });
  });
  return {
    service,
    counts,
    requests: () => requests,
    valid: {
      success: true,
      hostname: 'localhost',
      action: 'register',
      challenge_ts: now.toISOString(),
    },
  };
}
test('challenge requires proof and rejects concurrent/local replays before provider convergence', async () => {
  const data = challenge(null),
    f = challenge(data.valid);
  await assert.rejects(f.service.verify(undefined, 'register'), (e) => e.getStatus() === 403);
  const results = await Promise.allSettled([
    f.service.verify('unique-token', 'register'),
    f.service.verify('unique-token', 'register'),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(f.requests(), 1);
  await assert.rejects(f.service.verify('unique-token', 'register'), (e) => e.getStatus() === 403);
});
test('wrong hostname/action, expired/future claims and provider failure cannot bypass verification', async () => {
  const { valid } = challenge(null);
  for (const extra of [
    { success: false },
    { hostname: 'other.example' },
    { action: 'google' },
    { challenge_ts: '2026-12-12T11:54:59Z' },
    { challenge_ts: '2026-12-12T12:01:00Z' },
  ]) {
    const f = challenge({ ...valid, ...extra });
    await assert.rejects(
      f.service.verify('unique-token', 'register'),
      (e) => e.getStatus() === 403,
    );
  }
  const failed = challenge(new Error('provider-offline'));
  await assert.rejects(
    failed.service.verify('unique-token', 'register'),
    (e) => e.getStatus() === 503,
  );
  const optional = challenge(valid, 'optional');
  assert.equal(await optional.service.verify(undefined, 'register'), false);
  assert.equal(optional.requests(), 0);
});

const test = require('node:test'),
  assert = require('node:assert/strict');
const { harness } = require('./helpers.cjs');
const { AuthSettings } = require('../../dist-auth/auth/auth-settings');
const {
  AbuseRepository,
} = require('../../dist-auth/modules/auth/persistence/repositories/abuse.repository');
const {
  EmailBudgetService,
  EmailDeferred,
  EMAIL_ROLLING_MS,
} = require('../../dist-auth/modules/email/business/services/email-budget.service');
const {
  EmailDeliveryError,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const day = 86400000;
const message = {
  to: 'rolling@example.test',
  subject: 'Synthetic',
  text: 'Synthetic',
  html: 'Synthetic',
};
const provider = { send: async () => ({ providerId: 'synthetic-only' }) };
async function usage(repo, now) {
  return (
    (
      await repo.records
        .aggregate([
          { $match: { kind: 'email-rolling', until: { $gt: now } } },
          { $group: { _id: null, total: { $sum: '$total' }, normal: { $sum: '$normal' } } },
        ])
        .toArray()
    )[0] ?? { total: 0, normal: 0 }
  );
}
const config = { AUTH_SECURITY_MODE: 'enforce' };

test('32-day expiry is exact before/at/after boundaries across leap dates and year rollover', async () => {
  assert.equal(EMAIL_ROLLING_MS, 32 * day);
  for (const start of ['2040-02-28T12:34:56.789Z', '2040-12-15T12:34:56.789Z']) {
    const h = await harness({
      ...config,
      AUTH_EMAIL_MONTHLY_LIMIT: '2',
      AUTH_EMAIL_NORMAL_MONTHLY_LIMIT: '1',
    });
    try {
      h.clock.instant = Date.parse(start);
      const budget = h.app.get(EmailBudgetService),
        repo = h.app.get(AbuseRepository);
      await budget.send(provider, message, { idempotencyKey: 'first', priority: 'normal' });
      const end = h.clock.instant + 32 * day;
      h.app.get(AuthSettings).value.security.email.monthStartDay = 15;
      h.app.get(AuthSettings).value.security.email.monthResetTime = '23:59:59.999';
      h.clock.instant = end - 1;
      await assert.rejects(
        budget.send(provider, message, { idempotencyKey: 'too-soon', priority: 'normal' }),
        (e) => e instanceof EmailDeferred && e.until?.getTime() === end,
      );
      h.clock.instant = end;
      assert.equal((await usage(repo, h.clock.now())).total, 0);
      await budget.send(provider, message, { idempotencyKey: 'boundary', priority: 'normal' });
      h.clock.advance(1);
      assert.equal((await usage(repo, h.clock.now())).normal, 1);
      assert.equal(await repo.records.countDocuments({ _id: /^email-month:/ }), 0);
    } finally {
      await h.close();
    }
  }
});

test('legacy day/month counters migrate conservatively once; offsets, restart and policy edits cannot restore allowance', async (t) => {
  const h = await harness({
    ...config,
    AUTH_EMAIL_MONTHLY_LIMIT: '15',
    AUTH_EMAIL_NORMAL_MONTHLY_LIMIT: '6',
    AUTH_EMAIL_INITIAL_DAY: '2040-12-20',
    AUTH_EMAIL_INITIAL_DAY_USED: '4',
    AUTH_EMAIL_INITIAL_DAY_NORMAL: '2',
    AUTH_EMAIL_INITIAL_MONTH_USED: '12',
    AUTH_EMAIL_INITIAL_MONTH_NORMAL: '5',
  });
  let restarted;
  t.after(async () => {
    await restarted?.close();
    await h.close();
  });
  h.clock.instant = Date.parse('2040-12-28T12:00:00Z');
  const repo = h.app.get(AbuseRepository),
    budget = h.app.get(EmailBudgetService);
  const legacy = [
    { _id: 'email-activation', kind: 'control' },
    {
      _id: 'email-day:2040-12-20',
      kind: 'budget',
      total: 4,
      normal: 2,
      expiresAt: new Date(Date.parse('2040-12-21') + 90 * day),
    },
    {
      _id: 'email-day:2040-12-21',
      kind: 'budget',
      total: 3,
      normal: 1,
      expiresAt: new Date(Date.parse('2040-12-22') + 90 * day),
    },
    {
      _id: 'email-month:2040-12-01',
      kind: 'budget',
      total: 15,
      normal: 6,
      expiresAt: new Date(Date.parse('2041-01-01') + 90 * day),
    },
  ];
  await repo.records.insertMany(legacy);
  await assert.rejects(budget.checkAvailability('normal'));
  const before = await usage(repo, h.clock.now());
  assert.equal(before.total, 15);
  assert.equal(before.normal, 6);
  for (const row of legacy) assert.deepEqual(await repo.records.findOne({ _id: row._id }), row);
  assert.ok(await repo.records.findOne({ _id: 'email-rolling-control' }));
  await h.app.close();
  restarted = await createAuthApplication(
    {
      ...h.env,
      AUTH_EMAIL_MONTH_START_DAY: '31',
      AUTH_EMAIL_MONTH_RESET_TIME_UTC: '10:00:00.000',
      AUTH_EMAIL_INITIAL_MONTH_USED: '999',
      AUTH_EMAIL_INITIAL_MONTH_NORMAL: '999',
    },
    h.clock,
    false,
  );
  await restarted.listen(0, '127.0.0.1');
  await assert.rejects(restarted.get(EmailBudgetService).checkAvailability('auth'));
  assert.deepEqual(await usage(restarted.get(AbuseRepository), h.clock.now()), before);
  assert.equal(
    (await restarted.get(AbuseRepository).records.indexes()).some(
      (i) => i.name === 'auth_email_rolling_window',
    ),
    true,
  );
});

test('unattributed monthly usage and unknown normal classification remain charged for a full 32 days', async (t) => {
  const h = await harness({
    ...config,
    AUTH_EMAIL_MONTHLY_LIMIT: '7',
    AUTH_EMAIL_NORMAL_MONTHLY_LIMIT: '7',
  });
  t.after(() => h.close());
  h.clock.instant = Date.parse('2040-12-28T12:00:00Z');
  const repo = h.app.get(AbuseRepository),
    budget = h.app.get(EmailBudgetService),
    start = h.clock.instant;
  await repo.records.insertOne({ _id: 'email-month:unknown', kind: 'budget', total: 7 });
  await assert.rejects(budget.checkAvailability('auth'));
  assert.equal((await usage(repo, h.clock.now())).normal, 7);
  h.clock.instant = start + 32 * day - 1;
  await assert.rejects(budget.checkAvailability('auth'));
  h.clock.advance(1);
  await budget.checkAvailability('auth');
  assert.equal((await usage(repo, h.clock.now())).total, 0);
  assert.equal((await repo.records.findOne({ _id: 'email-month:unknown' })).total, 7);
});

test('fresh offsets seed once; daily attribution expires conservatively and missing controls fail closed', async (t) => {
  const h = await harness({
    ...config,
    AUTH_EMAIL_INITIAL_DAY: '2040-12-28',
    AUTH_EMAIL_INITIAL_DAY_USED: '2',
    AUTH_EMAIL_INITIAL_DAY_NORMAL: '1',
    AUTH_EMAIL_INITIAL_MONTH_USED: '4',
    AUTH_EMAIL_INITIAL_MONTH_NORMAL: '2',
  });
  t.after(() => h.close());
  h.clock.instant = Date.parse('2040-12-28T12:00:00Z');
  const repo = h.app.get(AbuseRepository),
    budget = h.app.get(EmailBudgetService),
    start = h.clock.instant;
  await budget.checkAvailability();
  await budget.checkAvailability();
  assert.equal((await usage(repo, h.clock.now())).total, 4);
  assert.equal((await repo.records.findOne({ _id: 'email-day:2040-12-28' })).total, 2);
  h.clock.instant = start + 32 * day;
  assert.equal((await usage(repo, h.clock.now())).total, 2);
  h.clock.instant = Date.parse('2040-12-29') + 32 * day;
  assert.equal((await usage(repo, h.clock.now())).total, 0);
  await repo.records.deleteOne({ _id: 'email-rolling-control' });
  await assert.rejects(budget.checkAvailability());
  assert.equal(await repo.records.countDocuments({ _id: 'email-rolling-control' }), 0);
});

test('production migration needs explicit approval; missing retained history and clock rollback never grant capacity', async (t) => {
  const h = await harness(config);
  t.after(() => h.close());
  h.clock.instant = Date.parse('2040-12-28T12:00:00Z');
  const settings = h.app.get(AuthSettings),
    repo = h.app.get(AbuseRepository),
    budget = h.app.get(EmailBudgetService);
  settings.value.mode = 'auth-production';
  settings.value.security.email.rollingMigrationApproved = false;
  await repo.records.insertOne({ _id: 'email-activation', kind: 'control' });
  await assert.rejects(budget.checkAvailability());
  assert.equal(await repo.records.countDocuments({ _id: 'email-rolling-control' }), 0);
  settings.value.security.email.rollingMigrationApproved = true;
  await assert.rejects(budget.checkAvailability());
  const totals = await usage(repo, h.clock.now());
  assert.equal(totals.total, 2400);
  assert.equal(totals.normal, 900);
  settings.value.security.email.rollingMigrationApproved = false;
  h.clock.advance(-1);
  await assert.rejects(budget.checkAvailability());
  assert.deepEqual(await usage(repo, h.clock.now()), totals);
});

test('known monthly rejection uses bounded cooldown without a reset timestamp; retry extends one debit and ambiguity is never replayed', async (t) => {
  const h = await harness(config);
  t.after(() => h.close());
  h.clock.instant = Date.parse('2040-12-28T12:00:00Z');
  const budget = h.app.get(EmailBudgetService),
    repo = h.app.get(AbuseRepository),
    start = h.clock.instant;
  let calls = 0;
  await assert.rejects(
    budget.send(
      {
        send: async () => {
          calls++;
          throw new EmailDeliveryError(429, true, 60, 'month');
        },
      },
      message,
      { idempotencyKey: 'rejected' },
    ),
    (e) => e.until?.getTime() === start + 3600000,
  );
  assert.equal((await usage(repo, h.clock.now())).total, 1);
  h.clock.advance(3600000 - 1);
  await assert.rejects(budget.checkAvailability());
  h.clock.advance(1);
  await assert.rejects(
    budget.send(
      {
        send: async () => {
          calls++;
          throw new EmailDeliveryError(0, true);
        },
      },
      message,
      { idempotencyKey: 'rejected' },
    ),
  );
  assert.equal((await usage(repo, h.clock.now())).total, 1);
  const debit = await repo.records.findOne({ _id: /^email-roll:reservation:/ });
  assert.equal(+debit.until, start + 3600000 + 32 * day);
  h.clock.advance(day);
  await assert.rejects(budget.send(provider, message, { idempotencyKey: 'rejected' }));
  assert.equal(calls, 2);
  await repo.records.updateOne(
    { _id: 'email-provider' },
    { $set: { until: new Date(h.clock.instant + 2 * day) } },
  );
  await assert.rejects(
    budget.checkAvailability(),
    (e) => e.until?.getTime() === h.clock.instant + 2 * day,
  );
});

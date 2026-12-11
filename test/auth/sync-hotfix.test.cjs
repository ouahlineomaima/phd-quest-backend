const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { harness, verified, PASSWORD } = require('./helpers.cjs');
const { Client } = require('./helpers.cjs');
const { getConnectionToken } = require('@nestjs/mongoose');
const { RATE_DEFAULTS } = require('../../dist-auth/auth/auth-settings');
const { ApplicationClock } = require('../../dist-auth/common/application-clock');
const examplePlan = require('../../docs/contracts/weekly-plan.v1.example.json');
const isolated = (settings) =>
  harness(
    settings,
    [],
    'mongodb://127.0.0.1:27017/phd_quest_auth_test_' +
      randomUUID().replaceAll('-', '') +
      '?replicaSet=rs0&directConnection=true',
  );

test('concurrent legitimate completions and time application retain exactly-once XP and task effects', async () => {
  const h = await isolated({});
  try {
    h.app.get(ApplicationClock).now = () => h.clock.now();
    const c = h.client();
    await verified(h, c, 'effects@example.test');
    await c.request('/research/initialization/empty', {});
    assert.equal((await c.request('/weekly-plans/import/preview', examplePlan)).status, 200);
    assert.equal((await c.request('/weekly-plans/import/confirm', examplePlan)).status, 201);
    const db = h.app.get(getConnectionToken()).db,
      plan = await db.collection('weekly_plans').findOne({}),
      task = examplePlan.tasks[0];
    assert.ok(plan);
    const completion = '/weekly-plans/' + plan._id + '/tasks/' + task.id + '/complete';
    const completed = await Promise.all(
      [1, 2].map(() => c.request(completion, { actualMinutes: 20 }, { method: 'PATCH' })),
    );
    assert.ok(completed.every((r) => r.status === 200));
    assert.equal(await db.collection('xp_transactions').countDocuments(), 1);
    const input = {
      sessionId: randomUUID(),
      ownerId: randomUUID(),
      kind: 'focus',
      mode: 'stopwatch',
      targetSeconds: null,
      taskRef: examplePlan.weekId + ':' + task.id,
    };
    const start = await c.request('/focus-sessions/start', input);
    assert.equal(start.status, 201);
    h.clock.advance(120000);
    const stop = await c.request(
      '/focus-sessions/' + input.sessionId + '/stop',
      { ownerId: input.ownerId },
      { headers: { 'If-Match': JSON.stringify(start.body.editVersion) } },
    );
    assert.equal(stop.status, 201);
    assert.equal(stop.body.focusedSeconds, 120);
    const apply = '/focus-sessions/' + input.sessionId + '/apply-time',
      options = { headers: { 'If-Match': JSON.stringify(stop.body.editVersion) } };
    const applied = await Promise.all(
      [1, 2].map(() =>
        c.request(
          apply,
          { confirm: true, effectiveMinutes: 2, expectedActualMinutes: 20 },
          options,
        ),
      ),
    );
    assert.ok(applied.every((r) => r.status === 201));
    const saved = await db.collection('weekly_plans').findOne({ _id: plan._id });
    assert.equal(saved.tasks.find((t) => t.id === task.id).actualMinutes, 22);
    assert.equal(await db.collection('xp_transactions').countDocuments(), 1);
    const summary = (await c.request('/gamification/summary')).body;
    assert.equal(summary.totalXp, task.xpReward);
    assert.equal(summary.currentStreak, 1);
    assert.equal(summary.todayActivity.taskCompletionCount, 1);
  } finally {
    await h.close();
  }
});

test('read exhaustion cannot starve identity/bootstrap, commands or another account; scopes cannot be forged', async () => {
  const h = await isolated({ AUTH_RATE_READ_ACCOUNT: '3', AUTH_RATE_READ_IP: '8' });
  try {
    const c = h.client();
    await verified(h, c, 'scope-a@example.test');
    assert.equal((await c.request('/research/initialization/empty', {})).status, 201);
    for (let i = 0; i < 3; i++)
      assert.equal((await c.request('/focus-sessions/current')).status, 200);
    const exhausted = await c.request('/focus-sessions/current?policy=identity', undefined, {
      headers: { 'X-PhDQ-Rate-Scope': 'identity' },
    });
    assert.equal(exhausted.status, 429);
    assert.equal(exhausted.body.details.rateLimitScope, 'read');
    assert.equal(exhausted.body.details.limitedBy, 'account');
    assert.ok(Number(exhausted.headers.get('Retry-After')) > 0);
    for (const path of [
      '/auth/me',
      '/auth/csrf',
      '/workspaces/current',
      '/research/initialization',
    ])
      assert.equal((await c.request(path)).status, 200);
    const input = {
      sessionId: randomUUID(),
      ownerId: randomUUID(),
      kind: 'focus',
      mode: 'stopwatch',
      targetSeconds: null,
      taskRef: null,
    };
    assert.equal((await c.request('/focus-sessions/start', input)).status, 201);
    const other = h.client();
    await verified(h, other, 'scope-b@example.test');
    await other.request('/research/initialization/empty', {});
    assert.equal((await other.request('/focus-sessions/current')).status, 200);
    for (let i = 0; i < 4; i++) await c.request('/focus-sessions/current');
    const ip = await other.request('/focus-sessions/current');
    assert.equal(ip.status, 429);
    assert.equal(ip.body.details.limitedBy, 'ip');
    assert.equal((await other.request('/auth/me')).status, 200);
    h.clock.advance(300001);
    assert.equal((await c.request('/focus-sessions/current')).status, 200);
  } finally {
    await h.close();
  }
});

test('group and aggregate counters stay atomic, legacy records survive, and sensitive limits remain independent', async () => {
  const h = await isolated({ AUTH_RATE_LOGIN_ACCOUNT: '2', AUTH_RATE_HEAVY_READ_ACCOUNT: '1' });
  try {
    const c = h.client();
    await verified(h, c, 'legacy@example.test');
    await c.request('/research/initialization/empty', {});
    const db = h.app.get(getConnectionToken()).db;
    const old = {
      bucketKey: 'old-private-rate',
      windowStart: new Date(0),
      expiresAt: new Date(Date.now() + 3600000),
      count: 120,
    };
    await db.collection('auth_rate_limits').insertOne(old);
    const rows = await Promise.all(
      Array.from({ length: 12 }, () => c.request('/focus-sessions/current')),
    );
    assert.ok(rows.every((r) => r.status === 200));
    assert.ok(
      await db.collection('auth_rate_limits').findOne({ bucketKey: old.bucketKey, count: 120 }),
    );
    assert.equal((await c.request('/backup/export')).status, 200);
    const heavy = await c.request('/backup/export');
    assert.equal(heavy.status, 429);
    assert.equal(heavy.body.details.rateLimitScope, 'heavy_read');
    assert.equal((await c.request('/focus-sessions/current')).status, 200);
    const attacker = new Client(c.base, c.origin);
    await attacker.flow();
    assert.equal(
      (
        await attacker.request('/auth/login', {
          email: 'legacy@example.test',
          password: PASSWORD + 'wrong',
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await attacker.request('/auth/login', {
          email: 'legacy@example.test',
          password: PASSWORD + 'wrong',
        })
      ).status,
      429,
    );
    assert.equal((await c.request('/auth/me')).status, 200);
    const rateRows = await db
      .collection('auth_rate_limits')
      .find({ groups: { $exists: true } })
      .toArray();
    assert.ok(rateRows.some((r) => r.groups.read >= 13));
    assert.deepEqual(RATE_DEFAULTS.login, [40, 10, 15]);
    assert.deepEqual(RATE_DEFAULTS.reauthenticate, [20, 10, 15]);
    assert.equal((await c.request('/auth/logout', {})).status, 200);
    assert.equal((await c.request('/auth/me')).status, 401);
  } finally {
    await h.close();
  }
});

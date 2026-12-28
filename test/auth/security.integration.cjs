// PREPARED ONLY. Existing harness reserves UUID test databases and memory email.
const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { harness, verified, PASSWORD } = require('./helpers.cjs');
const {
  AbuseProtection,
  SecurityLimit,
  DAY_MS,
} = require('../../dist-auth/modules/auth/business/services/abuse-protection.service');
const {
  AbuseRepository,
} = require('../../dist-auth/modules/auth/persistence/repositories/abuse.repository');
const {
  EmailBudgetService,
  EmailDeferred,
} = require('../../dist-auth/modules/email/business/services/email-budget.service');
const {
  EmailDeliveryError,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const {
  PendingAccountCleanup,
} = require('../../dist-auth/modules/auth/business/services/pending-account-cleanup.service');
const { UserStatus } = require('../../dist-auth/modules/users/persistence/enums/user-status.enum');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthSettings } = require('../../dist-auth/auth/auth-settings');
const cfg = {
  AUTH_SECURITY_MODE: 'enforce',
  AUTH_RATE_REGISTER_IP: '100',
  AUTH_PENDING_CLEANUP_MODE: 'disabled',
};
const message = {
  to: 'synthetic@example.test',
  subject: 'Synthetic',
  text: 'Synthetic',
  html: '<p>Synthetic</p>',
};
test('staged off and optional modes accept legacy payloads without challenge proof', async () => {
  const h = await harness({
    AUTH_SECURITY_MODE: 'off',
    AUTH_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    AUTH_TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  });
  try {
    await verified(h, h.client(), 'legacy-off@example.test');
    h.app.get(AuthSettings).value.security.turnstile.mode = 'optional';
    await verified(h, h.client(), 'legacy-optional@example.test');
    assert.equal(await h.users.model.countDocuments(), 2);
  } finally {
    await h.close();
  }
});
test('Google shares the password admission cap while stable-subject login, linking and collisions stay protected', async () => {
  const { mockOidc } = require('./mock-oidc.cjs'),
    provider = await mockOidc();
  let h;
  try {
    h = await harness({
      ...cfg,
      AUTH_REGISTRATION_DAILY_LIMIT: '2',
      AUTH_GOOGLE_CLIENT_ID: 'mock-client',
      AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
      AUTH_OIDC_TEST_ISSUER: provider.issuer,
    });
    h.mail = h.mail.delivery;
    const password = h.client();
    await verified(h, password, 'password@example.test');
    const google = async (client, claims, link = false) => {
      if (!link) await client.flow();
      const start = await client.request(
        link ? '/auth/identities/google/link' : '/auth/google/start',
        {},
      );
      assert.equal(start.status, 200);
      return client.request(
        '/auth/google/callback?' + provider.authorize(start.body.authorizationUrl, claims),
      );
    };
    assert.equal(
      (await google(h.client(), { sub: 'stable-subject', email: 'google@gmail.com' })).status,
      200,
    );
    const denied = await google(h.client(), { sub: 'third-subject', email: 'third@gmail.com' });
    assert.equal(denied.status, 429);
    assert.equal(denied.body.code, 'REGISTRATION_CAPACITY');
    assert.equal(
      (await google(h.client(), { sub: 'stable-subject', email: 'changed@gmail.com' })).status,
      200,
    );
    assert.equal(
      (await google(password, { sub: 'explicit-link', email: 'password@example.test' }, true))
        .status,
      200,
    );
    const collision = await google(h.client(), {
      sub: 'conflicting-subject',
      email: 'password@example.test',
    });
    assert.equal(collision.status, 409);
    assert.equal(await h.users.model.countDocuments(), 2);
    assert.equal(
      (
        await h.app
          .get(AbuseRepository)
          .records.findOne({ _id: 'admissions:' + h.clock.now().toISOString().slice(0, 10) })
      ).total,
      2,
    );
  } finally {
    if (h) await h.close();
    await provider.close();
  }
});
test('first activation includes accounts already created in the current UTC day', async () => {
  const h = await harness({ ...cfg, AUTH_REGISTRATION_DAILY_LIMIT: '1' });
  try {
    await h.repo.transaction((tx) =>
      h.users.create('pre-activation@example.test', 'Synthetic', tx),
    );
    await assert.rejects(
      h.app.get(AbuseProtection).registrationAttempt(),
      (e) => e.getResponse().code === 'REGISTRATION_CAPACITY',
    );
    assert.equal(await h.users.model.countDocuments(), 1);
  } finally {
    await h.close();
  }
});
test('pre-hash attempts and shared hash slots reject excess work before expensive hashing', async () => {
  const h = await harness({
    ...cfg,
    AUTH_REGISTRATION_HASH_CONCURRENCY: '1',
    AUTH_REGISTRATION_ATTEMPTS_PER_MINUTE: '2',
  });
  let release;
  try {
    const protection = h.app.get(AbuseProtection);
    let hashes = 0;
    const entered = new Promise((resolve) => {
      release = resolve;
    });
    let started;
    const ready = new Promise((resolve) => {
      started = resolve;
    });
    const first = protection.hash(async () => {
      hashes++;
      started();
      await entered;
      return 'synthetic';
    });
    await ready;
    await assert.rejects(
      protection.hash(async () => {
        hashes++;
      }),
      (e) => e.getResponse().code === 'REGISTRATION_BUSY',
    );
    assert.equal(hashes, 1);
    release();
    await first;
    await protection.hash(async () => {
      hashes++;
    });
    assert.equal(hashes, 2);
    await protection.registrationAttempt();
    await protection.registrationAttempt();
    await assert.rejects(
      protection.registrationAttempt(),
      (e) => e.getResponse().code === 'REGISTRATION_BUSY',
    );
    h.clock.advance(61000);
    await protection.registrationAttempt();
  } finally {
    release?.();
    await h.close();
  }
});
test('required challenges cannot be bypassed through direct protected endpoints; login/config stay independent', async () => {
  const h = await harness({
    ...cfg,
    AUTH_TURNSTILE_MODE: 'required',
    AUTH_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    AUTH_TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  });
  try {
    const client = h.client();
    await client.flow();
    for (const [path, body] of [
      [
        '/auth/register',
        {
          email: 'blocked@example.test',
          displayName: 'Synthetic',
          password: PASSWORD,
          passwordConfirmation: PASSWORD,
        },
      ],
      ['/auth/password/forgot', { email: 'blocked@example.test' }],
      ['/auth/email/resend', { email: 'blocked@example.test' }],
      ['/auth/google/start', { returnPath: '/auth/complete' }],
    ]) {
      const response = await client.request(path, body);
      assert.equal(response.status, 403);
      assert.equal(response.body.code, 'CHALLENGE_REQUIRED');
    }
    assert.equal(await h.users.model.countDocuments(), 0);
    const config = await client.request('/auth/protection');
    assert.equal(config.status, 200);
    assert.deepEqual(Object.keys(config.body).sort(), ['mode', 'siteKey']);
    const login = await client.request('/auth/login', {
      email: 'missing@example.test',
      password: PASSWORD,
    });
    assert.equal(login.body.code, 'INVALID_CREDENTIALS');
  } finally {
    await h.close();
  }
});
test('20 committed password/Google admissions share one atomic day; existing login and restart remain safe', async () => {
  const h = await harness(cfg);
  let reboot;
  try {
    h.mail = h.mail.delivery; // The actual DI adapter stays wrapped; inspect memory capture only.
    const existing = h.client();
    await verified(h, existing, 'existing@example.test');
    const protection = h.app.get(AbuseProtection);
    await protection.prepareAdmission();
    await assert.rejects(
      h.repo.transaction(async (tx) => {
        await protection.admit(tx);
        await h.users.create('rollback@example.test', 'Synthetic', tx);
        throw Error('abort');
      }),
    );
    assert.equal(
      (
        await h.app
          .get(AbuseRepository)
          .records.findOne({ _id: 'admissions:' + h.clock.now().toISOString().slice(0, 10) })
      ).total,
      1,
    );
    const results = await Promise.allSettled(
      Array.from({ length: 23 }, (_, i) =>
        h.repo.transaction(async (tx) => {
          await protection.admit(tx);
          const user = await h.users.create('admission-' + i + '@example.test', 'Synthetic', tx);
          await h.repo.createIdentity(
            {
              userId: user._id,
              provider: i % 2 ? 'google' : 'password',
              ...(i % 2
                ? { issuer: 'https://accounts.google.com', subject: randomUUID() }
                : { passwordHash: 'synthetic-not-used-for-login' }),
            },
            tx,
          );
        }),
      ),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 19);
    assert.equal(await h.users.model.countDocuments(), 20);
    assert.ok(
      results
        .filter((r) => r.status === 'rejected')
        .every((r) => r.reason instanceof SecurityLimit),
    );
    const login = h.client();
    await login.flow();
    assert.equal(
      (await login.request('/auth/login', { email: 'existing@example.test', password: PASSWORD }))
        .status,
      200,
    );
    await h.app.close();
    reboot = await createAuthApplication(h.env, h.clock, false);
    await reboot.init();
    await assert.rejects(
      reboot.get(AbuseProtection).registrationAttempt(),
      (e) => e.getResponse().code === 'REGISTRATION_CAPACITY',
    );
    h.clock.advance(DAY_MS);
    await reboot.get(AbuseProtection).registrationAttempt();
    await reboot.close();
    reboot = undefined;
  } finally {
    if (reboot) await reboot.close();
    await h.close();
  }
});
test('concurrent normal/auth email reservations preserve daily/rolling ceilings and idempotency', async () => {
  const h = await harness({
    ...cfg,
    AUTH_EMAIL_DAILY_LIMIT: '8',
    AUTH_EMAIL_AUTH_RESERVED: '5',
    AUTH_EMAIL_NORMAL_DAILY_LIMIT: '3',
    AUTH_EMAIL_MONTHLY_LIMIT: '16',
    AUTH_EMAIL_NORMAL_MONTHLY_LIMIT: '6',
  });
  try {
    const budget = h.app.get(EmailBudgetService),
      repo = h.app.get(AbuseRepository);
    let sends = 0;
    h.clock.instant = Date.parse('2026-12-01T12:00:00Z');
    const provider = {
      send: async () => {
        sends++;
        return { providerId: 'synthetic' };
      },
    };
    // Pace these discrete seconds so the provider-rate gate does not mask quota assertions.
    for (let i = 0; i < 3; i++)
      await budget.send(provider, message, { idempotencyKey: 'normal-' + i, priority: 'normal' });
    h.clock.advance(2000);
    await assert.rejects(
      budget.send(provider, message, { idempotencyKey: 'normal-over', priority: 'normal' }),
      (e) => e instanceof EmailDeferred,
    );
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        budget.send(provider, message, { idempotencyKey: 'auth-' + i, priority: 'auth' }),
      ),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 5);
    assert.equal(sends, 8);
    await budget.send(provider, message, { idempotencyKey: 'auth-0', priority: 'auth' });
    assert.equal(sends, 8);
    const rows = await repo.records.find({ kind: 'budget', _id: /^email-(day|month):/ }).toArray();
    assert.ok(rows.every((r) => r.total === 8 && r.normal === 3));
    h.clock.advance(DAY_MS);
    for (let i = 0; i < 8; i++) {
      if (i === 3) h.clock.advance(2000);
      await budget.send(provider, message, {
        idempotencyKey: 'second-day-' + i,
        priority: i < 3 ? 'normal' : 'auth',
      });
    }
    assert.equal(sends, 16);
    assert.equal(
      (
        await repo.records
          .aggregate([
            { $match: { kind: 'email-rolling' } },
            { $group: { _id: null, normal: { $sum: '$normal' } } },
          ])
          .toArray()
      )[0].normal,
      6,
    );
    h.clock.advance(DAY_MS);
    await assert.rejects(
      budget.send(provider, message, { idempotencyKey: 'month-over', priority: 'auth' }),
      (e) => e instanceof EmailDeferred,
    );
    h.clock.advance(32 * DAY_MS);
    await budget.send(provider, message, { idempotencyKey: 'new-month', priority: 'normal' });
  } finally {
    await h.close();
  }
});
test('provider429 defers, ambiguous failure stays charged and cannot be blindly replayed; offsets survive restart', async () => {
  const today = new Date().toISOString().slice(0, 10),
    month = today.slice(0, 7) + '-01';
  const h = await harness({
    ...cfg,
    AUTH_EMAIL_INITIAL_DAY: today,
    AUTH_EMAIL_INITIAL_MONTH_START: month,
    AUTH_EMAIL_INITIAL_DAY_USED: '4',
    AUTH_EMAIL_INITIAL_DAY_NORMAL: '2',
    AUTH_EMAIL_INITIAL_MONTH_USED: '4',
    AUTH_EMAIL_INITIAL_MONTH_NORMAL: '2',
  });
  try {
    const budget = h.app.get(EmailBudgetService);
    let calls = 0;
    const ambiguous = {
      send: async () => {
        calls++;
        throw new EmailDeliveryError(0, true);
      },
    };
    await assert.rejects(
      budget.send(ambiguous, message, { idempotencyKey: 'uncertain', priority: 'auth' }),
    );
    const baseline = await h.app
      .get(AbuseRepository)
      .records.findOne({ _id: 'email-day:' + today });
    assert.equal(baseline.total, 5);
    assert.equal(baseline.normal, 2);
    h.clock.advance(61000);
    await assert.rejects(
      budget.send(ambiguous, message, { idempotencyKey: 'uncertain', priority: 'auth' }),
    );
    assert.equal(calls, 1);
    const limited = {
      send: async () => {
        calls++;
        throw new EmailDeliveryError(429, true, 90, 'day');
      },
    };
    await assert.rejects(
      budget.send(limited, message, { idempotencyKey: 'limited', priority: 'normal' }),
      (e) => e instanceof EmailDeferred,
    );
    await assert.rejects(
      budget.checkAvailability(),
      (e) => e.getResponse().code === 'EMAIL_TEMPORARILY_UNAVAILABLE',
    );
    h.clock.advance(DAY_MS);
    await budget.send({ send: async () => ({ providerId: 'recovered' }) }, message, {
      idempotencyKey: 'limited',
      priority: 'normal',
    });
    const settings = h.app.get(AuthSettings),
      repo = h.app.get(AbuseRepository);
    const fresh = new EmailBudgetService(repo, h.app.get(AbuseProtection), settings);
    await fresh.send(
      {
        send: async () => {
          throw Error('must use cached receipt');
        },
      },
      message,
      { idempotencyKey: 'limited', priority: 'normal' },
    );
  } finally {
    await h.close();
  }
});
test('normal outbox quota deferral preserves in-app notice, attempts and recovery without consuming auth reserve', async () => {
  const h = await harness({
    ...cfg,
    AUTH_EMAIL_NORMAL_DAILY_LIMIT: '0',
    NOTIFICATIONS_EMAIL_ENABLED: 'true',
  });
  try {
    h.mail = h.mail.delivery;
    const a = h.client(),
      b = h.client();
    await verified(h, a, 'social-a@example.test');
    await verified(h, b, 'social-b@example.test');
    // Feature 6 requires explicit Email opt-in; this case exercises budget deferral.
    const prefs = (await b.request('/notifications/preferences')).body;
    prefs.categories.social.email = true;
    prefs.notificationQuiet.enabled = false;
    const opted = await b.request(
      '/notifications/preferences',
      Object.fromEntries(
        [
          'version',
          'categories',
          'reminders',
          'leadMinutes',
          'dailyHour',
          'quietStart',
          'quietEnd',
          'reminderSettings',
          'reminderSound',
          'celebrations',
          'desktopDetails',
          'notificationQuiet',
        ].map((key) => [key, prefs[key]]),
      ),
    );
    assert.ok(opted.status === 200 || opted.status === 201);
    const request = await a.request('/friends/requests', {
      by: 'email',
      value: 'social-b@example.test',
    });
    assert.equal(request.status, 201);
    const {
      NotificationDeliveryService,
    } = require('../../dist-auth/modules/notifications/business/services/notification-delivery.service');
    await h.app.get(NotificationDeliveryService).drain();
    const repo = h.app.get(AbuseRepository),
      db = repo.connection;
    const job = await db.collection('notification_outbox').findOne({});
    assert.equal(job.state, 'pending');
    assert.equal(job.attempts, 0);
    assert.equal(job.diagnostic, 'email-budget-deferred');
    assert.ok(job.nextAttemptAt > h.clock.now());
    assert.ok(await db.collection('notifications').findOne({ _id: job.notificationId }));
    await h.app.get(EmailBudgetService).send({ send: async () => {} }, message, {
      idempotencyKey: 'reserved-auth',
      priority: 'auth',
    });
  } finally {
    await h.close();
  }
});
test('cleanup dry-run never alters accounts; deletion skips verified/workspace/history and races safely', async () => {
  const h = await harness({
    ...cfg,
    AUTH_PENDING_CLEANUP_MODE: 'dry-run',
    AUTH_PENDING_CLEANUP_BATCH: '20',
  });
  try {
    const repo = h.app.get(AbuseRepository),
      cleanup = h.app.get(PendingAccountCleanup),
      settings = h.app.get(AuthSettings);
    const old = [];
    for (const label of ['eligible', 'protected', 'verified', 'race', 'history'])
      old.push(
        await h.repo.transaction(async (tx) => {
          const u = await h.users.create(label + '@example.test', label, tx);
          await h.repo.createIdentity(
            { userId: u._id, provider: 'password', passwordHash: 'synthetic' },
            tx,
          );
          await h.users.model.collection.updateOne(
            { _id: u._id },
            { $set: { createdAt: new Date(+h.clock.now() - 8 * DAY_MS) } },
            { session: tx },
          );
          return u;
        }),
      );
    await repo.connection.collection('workspaces').insertOne({
      _id: old[1]._id,
      createdBy: old[1]._id,
      type: 'PERSONAL',
      name: 'Protected existing workspace',
    });
    await repo.connection
      .collection('social_profiles')
      .insertOne({ _id: old[4]._id, userId: old[4]._id });
    await h.repo.transaction((tx) => h.users.verify(old[2], h.clock.now(), tx));
    const before = await h.users.byId(old[0]._id);
    settings.value.security.cleanup.mode = 'disabled';
    const controlsBefore = await repo.records.countDocuments();
    await cleanup.tick();
    assert.equal(await repo.records.countDocuments(), controlsBefore);
    settings.value.security.cleanup.mode = 'dry-run';
    await cleanup.tick();
    assert.deepEqual(await h.users.byId(old[0]._id), before);
    settings.value.security.cleanup.mode = 'enabled';
    h.clock.advance(6 * 60000);
    // The prior dry-run cursor has reached the end. One bounded tick wraps it;
    // the next scheduled tick revisits candidates under the enabled policy.
    await cleanup.tick();
    h.clock.advance(6 * 60000);
    const result = await Promise.allSettled([
      cleanup.tick(),
      h.repo.transaction((tx) => h.users.verify(old[3], h.clock.now(), tx)),
    ]);
    assert.equal(await h.users.byId(old[0]._id), null);
    assert.ok(await h.users.byId(old[1]._id));
    assert.equal((await h.users.byId(old[2]._id)).status, UserStatus.Active);
    assert.ok(await h.users.byId(old[4]._id));
    if (result[1].status === 'fulfilled' && result[1].value.modifiedCount === 1)
      assert.equal((await h.users.byId(old[3]._id)).status, UserStatus.Active);
    await cleanup.tick();
    assert.ok(await h.users.byId(old[1]._id));
  } finally {
    await h.close();
  }
});

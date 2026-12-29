const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { securitySettings } = require('../../dist-auth/auth/security-settings');
const {
  notificationSettings,
} = require('../../dist-auth/modules/notifications/business/services/notification-settings');
const {
  EmailDeferred,
} = require('../../dist-auth/modules/email/business/services/email-budget.service');
const {
  insertResearchNotice,
} = require('../../dist-auth/modules/notifications/business/services/research-notifications');
const {
  defaultPreferences,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');

test('rolling migration config needs no provider boundary, keeps cap/reserve validation and defaults notification email off', () => {
  const value = securitySettings(
    {
      AUTH_SECURITY_MODE: 'enforce',
      AUTH_EMAIL_USAGE_CONFIRMED: 'true',
      AUTH_EMAIL_INITIAL_DAY: '2040-12-28',
      AUTH_EMAIL_INITIAL_DAY_USED: '0',
      AUTH_EMAIL_INITIAL_DAY_NORMAL: '0',
      AUTH_EMAIL_INITIAL_MONTH_USED: '6',
      AUTH_EMAIL_INITIAL_MONTH_NORMAL: '0',
    },
    'auth-production',
    'https://phd-quest.pages.dev',
  );
  assert.equal(value.email.rollingMigrationApproved, false);
  assert.deepEqual(
    [
      value.email.daily,
      value.email.reserved,
      value.email.normalDaily,
      value.email.monthly,
      value.email.normalMonthly,
    ],
    [80, 50, 30, 2400, 900],
  );
  assert.equal(value.email.initialMonth, '');
  assert.equal(notificationSettings({}).emailEnabled, false);
  assert.equal(notificationSettings({}).pushEnabled, false);
  assert.throws(() => notificationSettings({ NOTIFICATIONS_EMAIL_ENABLED: 'yes' }));
  assert.throws(() =>
    notificationSettings({
      APP_RUNTIME_MODE: 'auth-production',
      NOTIFICATIONS_EMAIL_ENABLED: 'true',
      AUTH_SECURITY_MODE: 'off',
    }),
  );
  assert.equal(
    notificationSettings({
      APP_RUNTIME_MODE: 'auth-production',
      NOTIFICATIONS_EMAIL_ENABLED: 'true',
      AUTH_SECURITY_MODE: 'enforce',
    }).emailEnabled,
    true,
  );
  assert.throws(() =>
    securitySettings(
      { AUTH_EMAIL_ROLLING_MIGRATION_APPROVED: 'yes' },
      'auth-test',
      'http://localhost:3199',
    ),
  );
});

test('disabled external channels create no outbox work and never lease retained jobs; activation still requires saved opt-in', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('email-gate@example.test'),
    db = h.connection;
  const settings = h.get('auth/auth-settings', 'AuthSettings');
  const prefs = defaultPreferences(a.context.userId, a.context.workspaceId);
  prefs.categories.milestones.email = true;
  prefs.categories.milestones.push = true;
  await db.collection('notification_preferences').insertOne({ ...prefs, version: 1 });
  await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
    insertResearchNotice(
      db,
      s,
      a.context,
      {
        key: 'disabled',
        category: 'milestones',
        title: 'Synthetic',
        description: 'Synthetic',
        route: '/app/notifications',
      },
      h.clock.now(),
    ),
  );
  assert.equal(await db.collection('notification_outbox').countDocuments({}), 0);
  const notices = h.get(
    'modules/notifications/business/services/notifications.service',
    'NotificationsService',
  );
  const repo = h.get(
    'modules/social/persistence/repositories/social.repository',
    'SocialRepository',
  );
  await db
    .collection('notification_preferences')
    .updateOne({ _id: prefs._id }, { $set: { 'categories.social.email': true } });
  await repo.write(a.context.identity, (s) =>
    notices.emit(
      s,
      a.context.userId,
      a.context.userId,
      'friend-request',
      randomUUID(),
      1,
      'Synthetic',
      true,
    ),
  );
  assert.equal(await db.collection('notification_outbox').countDocuments({}), 0);
  const retained = {
    _id: randomUUID(),
    notificationId: 'unused',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: h.clock.now(),
    leaseUntil: null,
    leaseToken: null,
    createdAt: h.clock.now(),
    deliveredAt: null,
  };
  await db
    .collection('notification_outbox')
    .insertMany([retained, { ...retained, _id: randomUUID(), channel: 'push' }]);
  const delivery = h.get(
    'modules/notifications/business/services/notification-delivery.service',
    'NotificationDeliveryService',
  );
  assert.deepEqual(await delivery.drain(), { handled: 0 });
  assert.equal(
    await db.collection('notification_outbox').countDocuments({ state: 'pending', attempts: 0 }),
    2,
  );
  settings.value.notifications.emailEnabled = true;
  await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
    insertResearchNotice(
      db,
      s,
      a.context,
      {
        key: 'enabled',
        category: 'milestones',
        title: 'Synthetic',
        description: 'Synthetic',
        route: '/app/notifications',
      },
      h.clock.now(),
      false,
      true,
    ),
  );
  assert.equal(await db.collection('notification_outbox').countDocuments({ channel: 'email' }), 1);
  assert.equal(await db.collection('notification_outbox').countDocuments({ channel: 'push' }), 1);
});

test('quota-deferred notices become obsolete when recovery exceeds relevance and retain history', async (t) => {
  const h = await coreHarness(false, undefined, { NOTIFICATIONS_EMAIL_ENABLED: 'true' });
  t.after(() => h.close());
  const a = await h.actor('email-expiry@example.test'),
    db = h.connection;
  const prefs = defaultPreferences(a.context.userId, a.context.workspaceId);
  prefs.categories.milestones.email = true;
  prefs.notificationQuiet = { enabled: false, start: '22:00', end: '08:00' };
  await db.collection('notification_preferences').insertOne({ ...prefs, version: 1 });
  const delivery = h.get(
    'modules/notifications/business/services/notification-delivery.service',
    'NotificationDeliveryService',
  );
  // Source eligibility itself is covered by accepted reminder tests; isolate the new recovery/expiry boundary.
  delivery.current = async () => true;
  let calls = 0;
  delivery.delivery = {
    send: async () => {
      calls++;
      throw new EmailDeferred(new Date(+h.clock.now() + 3600000));
    },
  };
  await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
    insertResearchNotice(
      db,
      s,
      a.context,
      {
        key: 'expiring',
        category: 'milestones',
        title: 'Synthetic',
        description: 'Synthetic',
        route: '/app/notifications',
        expiresAt: new Date(+h.clock.now() + 60000),
      },
      h.clock.now(),
      false,
      true,
    ),
  );
  await delivery.drain();
  const job = await db.collection('notification_outbox').findOne({});
  assert.equal(job.state, 'obsolete');
  assert.equal(job.diagnostic, 'email-deferral-outlives-source');
  assert.equal(await db.collection('notifications').countDocuments({}), 1);
  await delivery.drain();
  assert.equal(calls, 1);
});

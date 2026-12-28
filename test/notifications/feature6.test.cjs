/* global AbortSignal, Headers, ReadableStream */
const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  defaultPreferences,
  validatePreferences,
  quiet,
  scheduledHour,
  pushEndpoint,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const {
  notificationSettings,
} = require('../../dist-auth/modules/notifications/business/services/notification-settings');
const {
  noticeObservedWrite,
} = require('../../dist-auth/modules/notifications/business/services/research-notifications');
test('independent channel defaults and strict explicit-save preference validation', () => {
  const p = defaultPreferences('u', 'w');
  for (const c of Object.values(p.categories))
    assert.deepEqual(c, { inApp: true, desktop: false, email: false, push: false });
  const { _id, userId, workspaceId, ...input } = p;
  assert.equal(validatePreferences(input).version, 0);
  for (const changed of [
    { ...input, extra: true },
    { ...input, version: -1 },
    { ...input, leadMinutes: 0 },
    {
      ...input,
      categories: {
        ...input.categories,
        readiness: { ...input.categories.readiness, email: 'false' },
      },
    },
    { ...input, reminders: { tasks: true } },
  ])
    assert.throws(() => validatePreferences(changed));
});
test('quiet hours wrap midnight, use account timezone and can be disabled', () => {
  const p = defaultPreferences('u', 'w');
  assert.equal(quiet(new Date('2026-12-28T23:30Z'), 'UTC', p), true);
  assert.equal(quiet(new Date('2026-12-28T23:30Z'), 'America/New_York', p), false);
  assert.equal(quiet(new Date('2026-12-28T08:00Z'), 'UTC', p), false);
  p.quietStart = p.quietEnd;
  assert.equal(quiet(new Date('2026-12-28T03:00Z'), 'UTC', p), false);
});
test('local reminder hour preserves DST gaps, folds and non-hour offsets', () => {
  assert.equal(
    scheduledHour('2027-03-14', 2, 'America/New_York').toISOString(),
    '2027-03-14T07:00:00.000Z',
  );
  assert.equal(
    scheduledHour('2027-11-07', 1, 'America/New_York').toISOString(),
    '2027-11-07T05:00:00.000Z',
  );
  assert.equal(
    scheduledHour('2026-12-28', 18, 'Asia/Kathmandu').toISOString(),
    '2026-12-28T12:15:00.000Z',
  );
});
test('Web Push admission rejects arbitrary hosts, credentials, ports and fake provider suffixes', () => {
  assert.match(pushEndpoint('https://fcm.googleapis.com/fcm/send/synthetic'), /^https:/);
  for (const value of [
    'http://fcm.googleapis.com/x',
    'https://127.0.0.1/x',
    'https://localhost/x',
    'https://fcm.googleapis.com.attacker.test/x',
    'https://fcm.googleapis.com:444/x',
    'https://a:b@fcm.googleapis.com/x',
    'https://evil.test/?next=https://fcm.googleapis.com',
  ])
    assert.throws(() => pushEndpoint(value));
});
test('push configuration fails closed; imports and restoration cannot generate historical events', () => {
  assert.equal(notificationSettings({}).pushEnabled, false);
  assert.throws(() => notificationSettings({ NOTIFICATIONS_PUSH_ENABLED: 'yes' }));
  assert.throws(() => notificationSettings({ NOTIFICATIONS_PUSH_ENABLED: 'true' }));
  assert.equal(noticeObservedWrite(['TASK_COMPLETE']), true);
  for (const permission of ['PLAN_IMPORT', 'BACKUP_RESTORE', 'GOAL_MIGRATE', 'SKILL_INITIALIZE'])
    assert.equal(noticeObservedWrite([permission]), false);
});
test('standard Web Push encryption uses bounded transport and sanitized provider failures', async (t) => {
  const sender = await import('web-push');
  const { createECDH, randomBytes } = require('node:crypto'),
    {
      defaultPushSender,
    } = require('../../dist-auth/modules/notifications/business/services/push-delivery.service');
  const vapid = sender.generateVAPIDKeys(),
    point = createECDH('prime256v1');
  point.generateKeys();
  assert.equal(
    notificationSettings({
      NOTIFICATIONS_PUSH_ENABLED: 'true',
      NOTIFICATIONS_VAPID_PUBLIC_KEY: vapid.publicKey,
      NOTIFICATIONS_VAPID_PRIVATE_KEY: vapid.privateKey,
      NOTIFICATIONS_VAPID_SUBJECT: 'mailto:synthetic@example.test',
    }).pushEnabled,
    true,
  );
  const sub = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
      keys: {
        p256dh: point.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    },
    options = {
      TTL: 3600,
      vapidDetails: {
        subject: 'mailto:synthetic@example.test',
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
      },
    };
  let calls = 0,
    cancelled = 0;
  t.mock.method(global, 'fetch', async (url, request) => {
    calls++;
    assert.equal(url, sub.endpoint);
    assert.equal(request.redirect, 'error');
    assert.ok(request.signal instanceof AbortSignal);
    assert.ok(request.body.byteLength > 20 && request.body.byteLength <= 4096);
    assert.ok(new Headers(request.headers).has('authorization'));
    return new Response(
      new ReadableStream({
        cancel() {
          cancelled++;
        },
      }),
      { status: 201 },
    );
  });
  assert.equal(
    (await defaultPushSender(sub, JSON.stringify({ id: 'synthetic' }), options)).statusCode,
    201,
  );
  assert.equal(cancelled, 1);
  await assert.rejects(() => defaultPushSender(sub, 'x'.repeat(1025), options));
  await assert.rejects(() =>
    defaultPushSender({ ...sub, endpoint: 'https://127.0.0.1/x' }, 'x', options),
  );
  assert.equal(calls, 1);
  global.fetch = async () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
  await assert.rejects(
    () => defaultPushSender(sub, 'x', options),
    (e) => e.statusCode === 429 && e.headers['retry-after'] === '120',
  );
});

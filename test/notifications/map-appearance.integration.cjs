const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const ok = (r) => {
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
  return r.body;
};
test('map appearance reuses isolated preferences without changing notification setup or delivery', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('map-a@example.test'),
    b = await h.actor('map-b@example.test');
  const endpoint = '/notifications/preferences/map-appearance';
  assert.equal((await h.client().request(endpoint)).status, 401);
  assert.deepEqual(ok(await a.client.request(endpoint)), {
    appearance: 'fantasy-game',
    version: 0,
  });
  assert.equal(await h.connection.collection('notification_preferences').countDocuments(), 0);
  const before = await h.connection.collection('notification_outbox').countDocuments();
  assert.deepEqual(
    ok(await a.client.request(endpoint, { appearance: 'anime-adventure', version: 0 })),
    { appearance: 'anime-adventure', version: 1 },
  );
  assert.deepEqual(ok(await b.client.request(endpoint)), {
    appearance: 'fantasy-game',
    version: 0,
  });
  assert.equal(
    (await a.client.request(endpoint, { appearance: 'fantasy-game', version: 0 })).status,
    409,
  );
  assert.equal((await a.client.request(endpoint, { appearance: 'other', version: 1 })).status, 400);
  assert.equal(
    (
      await a.client.request(endpoint, {
        appearance: 'fantasy-game',
        version: 1,
        userId: b.context.userId,
      })
    ).status,
    400,
  );
  const p = ok(await a.client.request('/notifications/preferences'));
  assert.equal(p.version, 0, 'appearance must not disable initial notification timezone setup');
  const body = Object.fromEntries(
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
    ].map((k) => [k, p[k]]),
  );
  ok(await a.client.request('/notifications/preferences', body));
  assert.deepEqual(ok(await a.client.request(endpoint)), {
    appearance: 'anime-adventure',
    version: 1,
  });
  const parallel = await Promise.all([
    a.client.request(endpoint, { appearance: 'fantasy-game', version: 1 }),
    a.client.request(endpoint, { appearance: 'anime-adventure', version: 1 }),
  ]);
  assert.deepEqual(parallel.map((r) => r.status).sort(), [201, 409]);
  const saved = ok(await a.client.request(endpoint));
  assert.equal(saved.version, 2);
  await h
    .get(
      'modules/notifications/business/services/notification-preferences.service',
      'NotificationPreferencesService',
    )
    .reset(a.context.identity, { scope: 'notifications', version: 1 });
  assert.deepEqual(
    ok(await a.client.request(endpoint)),
    saved,
    'notification reset must preserve appearance',
  );
  assert.equal(await h.connection.collection('notification_outbox').countDocuments(), before);
  assert.equal(await h.connection.collection('notification_reminders').countDocuments(), 0);
});

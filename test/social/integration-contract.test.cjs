const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { validateAuthEnvironment } = require('../../dist-auth/auth/auth-settings');
const { environment, ownedDatabase } = require('../../scripts/social-acceptance/config.cjs');
const { randomBytes, randomUUID } = require('node:crypto');
test('local acceptance runtime refuses wrong identity, providers and production; normal modes retain safeguards', () => {
  const config = {
      owner: randomUUID(),
      encryptionKey: randomBytes(32).toString('hex'),
      rateKey: randomBytes(32).toString('hex'),
    },
    env = environment(config);
  assert.equal(validateAuthEnvironment(env).database, 'phd_quest_social_acceptance');
  for (const patch of [
    { AUTH_MONGODB_URI: env.AUTH_MONGODB_URI.replace('social_acceptance', 'ux_demo') },
    { AUTH_PUBLIC_ORIGIN: 'https://phd-quest.pages.dev' },
    { AUTH_EMAIL_PROVIDER: 'resend' },
    { AUTH_GOOGLE_CLIENT_ID: 'mock' },
    { AUTH_SOCIAL_ACCEPTANCE: undefined },
    { APP_RUNTIME_MODE: 'auth-production', NODE_ENV: 'production' },
  ])
    assert.throws(() => validateAuthEnvironment({ ...env, ...patch }));
});
test('acceptance ownership refuses unexpected markers without mutating a database', async () => {
  let wrote = false;
  const db = {
    command: async () => ({ setName: 'rs0', isWritablePrimary: true }),
    listCollections: () => ({ toArray: async () => [{ name: 'auth_users' }] }),
    collection: () => ({
      findOne: async () => ({
        _id: 'auth-dev',
        application: 'phd-quest-auth',
        version: 1,
        socialAcceptanceOwner: 'another-owner',
        fixtureVersion: 1,
      }),
      insertOne: async () => {
        wrote = true;
      },
    }),
  };
  await assert.rejects(() => ownedDatabase({ db: () => db }, { owner: randomUUID() }, true));
  assert.equal(wrote, false);
});
test('owned summary/card contracts expose permitted aggregates without participant research ownership', async () => {
  const h = await coreHarness();
  try {
    const a = await h.actor('contract-a@example.test'),
      b = await h.actor('contract-b@example.test'),
      c = await h.actor('contract-c@example.test');
    const ok = async (actor, path, body, opts) => {
      const r = await actor.client.request(path, body, opts);
      assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
      return r.body;
    };
    const pair = await ok(a, '/friends/requests', {
      by: 'email',
      value: 'contract-b@example.test',
    });
    await ok(b, '/friends/' + pair.id + '/accept', { version: pair.version });
    const pendingFriend = await ok(c, '/friends/requests', {
      by: 'email',
      value: 'contract-a@example.test',
    });
    assert.deepEqual(await ok(a, '/friends/summary'), { friends: 1, incoming: 1, outgoing: 0 });
    const start = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      competition = await ok(a, '/competitions', {
        title: 'Safe card contract',
        type: 'race',
        metric: 'goals',
        target: 1,
        startDate: start,
        endDate: start,
        timezone: a.context.identity.user.timezone,
      });
    await ok(a, '/competitions/' + competition.id + '/invitations', {
      userId: b.context.userId,
      version: competition.version,
    });
    const page = await ok(b, '/competitions?list=invitations&pageSize=5');
    assert.equal(page.pagination.pageSize, 5);
    assert.equal(page.items[0].participantCount, 2);
    assert.equal(page.items[0].acceptedCount, 1);
    assert.equal(page.items[0].permittedActions.accept, true);
    assert.equal(page.items[0].leadingScore, null);
    assert.equal(JSON.stringify(page).includes('workspaceId'), false);
    assert.equal(JSON.stringify(page).includes('contract-a@'), false);
    const detail = await ok(b, '/competitions/' + competition.id);
    assert.equal(detail.participants.length, 0);
    assert.equal(detail.creatorName, a.context.identity.user.displayName);
    assert.equal((await c.client.request('/competitions/' + competition.id)).status, 404);
    assert.deepEqual(await ok(a, '/competitions/summary'), {
      active: 0,
      upcoming: 1,
      victories: 0,
    });
    assert.equal((await h.client().request('/competitions/summary')).status, 401);
    await ok(a, '/friends/' + pendingFriend.id + '/accept', { version: pendingFriend.version });
    await ok(a, '/competitions/' + competition.id + '/invitations', {
      userId: c.context.userId,
      version: competition.version,
    });
    await ok(b, '/competitions/' + competition.id + '/accept', { version: competition.version });
    h.clock.instant = Date.parse(competition.startsAt) + 1000;
    const goal = await ok(a, '/goals', { title: 'Synthetic proof', scope: 'research' });
    await ok(a, '/goals/' + goal.id + '/complete', {}, { method: 'PATCH' });
    h.clock.advance(1);
    await h
      .get('modules/competitions/business/services/competitions.service', 'CompetitionsService')
      .process(competition.id);
    const restricted = await ok(c, '/competitions?list=history');
    assert.equal(restricted.items[0].finalized, true);
    assert.deepEqual(restricted.items[0].winnerNames, []);
    assert.equal((await ok(c, '/competitions/' + competition.id)).participants.length, 0);
    assert.equal((await ok(b, '/competitions/' + competition.id)).winnerNames.length, 1);
  } finally {
    await h.close();
  }
});

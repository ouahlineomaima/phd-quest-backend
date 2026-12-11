const assert = require('node:assert/strict');
const { DemoClient } = require('../ux-demo/client.cjs');
const { environment } = require('./config.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const { SocialWorker } = require('../../dist-auth/modules/social/business/services/social-worker');
const {
  CompetitionsService,
} = require('../../dist-auth/modules/competitions/business/services/competitions.service');
const {
  NotificationDeliveryService,
} = require('../../dist-auth/modules/notifications/business/services/notification-delivery.service');
/** Additive owned fixtures only; never resets/replays the user's accepted scenarios. */
async function refinements(config, db, manifest) {
  const a = manifest.accounts.find((a) => a.alias === 'alex');
  const pairs = await db
    .collection('friendships')
    .find({ users: a.userId, status: 'accepted' })
    .toArray();
  const friends = manifest.accounts
    .filter((p) => p.userId !== a.userId && pairs.some((r) => r.users.includes(p.userId)))
    .slice(0, 2);
  assert.equal(
    friends.length,
    2,
    'Two accepted primary friends are required; existing relationships will not be changed.',
  );
  const now = Date.now(),
    today = new Date(now).toISOString().slice(0, 10),
    clock = new AuthClock();
  let instant = now;
  clock.now = () => new Date(instant);
  const app = await createAuthApplication(environment(config), clock, false);
  app.get(SocialWorker).onApplicationBootstrap = () => {};
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl(),
    clients = new Map(),
    competitions = {};
  try {
    for (const account of [a, ...friends]) {
      const client = new DemoClient(base);
      await client.login({ ...account, password: config.password });
      clients.set(account.userId, client);
    }
    const creator = clients.get(a.userId),
      service = app.get(CompetitionsService),
      delivery = app.get(NotificationDeliveryService);
    instant = Date.parse(today + 'T00:00:00Z') - 2 * 86400000;
    for (const [key, type, metric, target] of [
      ['victory', 'race', 'goals', 2],
      ['sharedAction', 'race', 'goals', 2],
      ['tiedLeaders', 'challenge', 'goals'],
      ['zeroScores', 'challenge', 'focus'],
    ]) {
      const row = await creator.request('/competitions', {
        title:
          'Refinement · ' +
          {
            victory: 'One goal from victory',
            sharedAction: 'Double celebration',
            tiedLeaders: 'Shared leaders',
            zeroScores: 'Fresh focus challenge',
          }[key],
        type,
        metric,
        ...(target ? { target } : {}),
        description: 'Additional synthetic acceptance fixture; existing scenarios retained.',
        startDate: today,
        endDate: new Date(now + 7 * 86400000).toISOString().slice(0, 10),
        timezone: 'Africa/Casablanca',
      });
      competitions[key] = row.id;
      for (const friend of friends) {
        await creator.request('/competitions/' + row.id + '/invitations', {
          userId: friend.userId,
          version: row.version,
        });
        await delivery.drain();
        await clients
          .get(friend.userId)
          .request('/competitions/' + row.id + '/accept', { version: row.version });
      }
    }
    instant = now;
    for (const id of Object.values(competitions)) await service.process(id);
    for (const account of [a, friends[0]]) {
      const client = clients.get(account.userId);
      const goal = await client.request('/goals', {
        title: 'Refinement · Evidence synthesis baseline',
        scope: 'research',
      });
      await client.patch('/goals/' + goal.id + '/complete', {});
      instant++;
    }
    const goal = await creator.request('/goals', {
      title: 'Refinement · Final research synthesis',
      scope: 'research',
    });
    let mailPair = null;
    for (const sender of manifest.accounts) {
      if (mailPair) break;
      for (const recipient of manifest.accounts) {
        if (sender.userId === recipient.userId) continue;
        const existing = await db
          .collection('friendships')
          .findOne({ users: { $all: [sender.userId, recipient.userId] } });
        if (
          existing &&
          (['pending', 'accepted'].includes(existing.status) ||
            existing.cooldownUntil > new Date(now))
        )
          continue;
        let client = clients.get(sender.userId);
        if (!client) {
          client = new DemoClient(base);
          await client.login({ ...sender, password: config.password });
          clients.set(sender.userId, client);
        }
        const request = await client.request('/friends/requests', {
          by: 'code',
          value: recipient.friendCode,
        });
        await delivery.drain();
        await client.request('/friends/' + request.id + '/cancel', { version: request.version });
        mailPair = {
          sender: sender.name,
          recipient: recipient.name,
          recipientEmail: recipient.email,
        };
        break;
      }
    }
    assert.ok(
      mailPair,
      'An eligible synthetic pair is required for branded friend-email/cancellation verification.',
    );
    await delivery.drain();
    for (const client of clients.values()) await client.request('/auth/logout', {});
    return {
      preparedAt: new Date(now).toISOString(),
      competitions,
      goalId: goal.id,
      goalTitle: goal.title,
      friendNames: friends.map((f) => f.name),
      mailPair,
    };
  } finally {
    await app.close();
  }
}
module.exports = { refinements };

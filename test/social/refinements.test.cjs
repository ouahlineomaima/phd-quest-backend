const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { authEmail } = require('../../dist-auth/modules/email/business/services/auth-email');
const { socialEmail } = require('../../dist-auth/modules/email/business/services/social-email');
test('social command quota reports its remaining window without cooling read or identity scopes', async () => {
  const {
    SocialRepository,
  } = require('../../dist-auth/modules/social/persistence/repositories/social.repository');
  const repo = new SocialRepository(
    { collection: () => ({ findOneAndUpdate: async () => ({ count: 2 }) }) },
    { now: () => new Date('2026-12-11T12:10:00Z') },
    {},
    {},
    { value: { rateKey: 'synthetic-test-key' } },
    {},
  );
  await assert.rejects(
    () => repo.rate('synthetic-user', 'request', 1),
    (error) => {
      const body = error.getResponse();
      assert.equal(body.code, 'SOCIAL_RATE_LIMITED');
      assert.equal(body.details.rateLimitScope, 'social_request');
      assert.equal(body.details.retryAfterSeconds, 3000);
      return true;
    },
  );
});
test('social/auth mail share branding, escaped content, safe review routes and text alternatives', () => {
  const notice = { type: 'competition-invitation', reference: randomUUID() };
  const c = {
    title: '<script>private & safe</script>',
    type: 'race',
    metric: 'focus',
    target: 60,
    startDate: '2026-12-12',
    endDate: '2026-12-13',
    timezone: 'Africa/Casablanca',
  };
  const social = socialEmail(
    'http://localhost:4200',
    'fixture@example.test',
    notice,
    'Sam <Chen>',
    c,
  );
  const auth = authEmail(
    'http://localhost:4200',
    'fixture@example.test',
    'Alex',
    'synthetic',
    'verification',
  );
  for (const mail of [auth, social]) {
    assert.match(mail.html, /background:#0b1020/);
    assert.match(mail.html, /Research\. Progress\. Achieve\./);
    assert.match(mail.html, /background:#7c3aed/);
    assert.ok(mail.text.length > 100);
  }
  assert.doesNotMatch(social.html, /<script>/);
  assert.match(social.html, /Sam &lt;Chen&gt;/);
  assert.match(social.text, /60 measured focus seconds/);
  assert.match(social.text, /2026-12-12/);
  assert.match(social.html, /Review competition/);
  assert.match(social.html, /\/app\/competitions\?competition=/);
  const friend = socialEmail(
    'http://localhost:4200',
    'fixture@example.test',
    { type: 'friend-request' },
    'Alex Morgan',
    null,
  );
  assert.match(friend.html, /Alex Morgan sent you a friend request/);
  assert.match(friend.html, /Review friend request/);
  assert.match(friend.text, /\/app\/friends/);
});
test('refined social commands preserve atomic cancellation, named results, scoped victory claims and leaving semantics', async (t) => {
  const h = await coreHarness();
  try {
    const anchor = Date.parse(
      new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10) + 'T12:00:00Z',
    );
    h.clock.instant = anchor;
    const actors = [];
    for (const n of ['a', 'b', 'c']) actors.push(await h.actor('refine-' + n + '@example.test'));
    const [a, b, c] = actors,
      db = h.connection.db;
    const call = async (actor, path, body, opts) => {
      const r = await actor.client.request(path, body, opts);
      assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
      return r.body;
    };
    await t.test(
      'direct code/email submissions, cancellation emits once without mail and removes old actions',
      async () => {
        const code = await call(b, '/friends/initialize', {});
        const request = await call(a, '/friends/requests', { by: 'code', value: code.friendCode });
        const original = (await call(b, '/notifications')).items.find(
          (n) => n.reference === request.id,
        );
        assert.match(original.title, /sent you a friend request/);
        assert.equal(
          (await call(b, '/notifications/' + original._id + '/context')).actions.length,
          2,
        );
        const mailCount = await db.collection('notification_outbox').countDocuments();
        await call(a, '/friends/' + request.id + '/cancel', { version: request.version });
        assert.equal(
          (
            await a.client.request('/friends/' + request.id + '/cancel', {
              version: request.version,
            })
          ).status,
          409,
        );
        const notices = (await call(b, '/notifications')).items;
        assert.equal(notices.filter((n) => n.type === 'friend-cancelled').length, 1);
        assert.match(
          notices.find((n) => n.type === 'friend-cancelled').title,
          /cancelled their friend request/,
        );
        assert.equal(await db.collection('notification_outbox').countDocuments(), mailCount);
        assert.deepEqual(
          (await call(b, '/notifications/' + original._id + '/context')).actions,
          [],
        );
        const again = await call(a, '/friends/requests', {
          by: 'email',
          value: 'refine-b@example.test',
        });
        await call(b, '/friends/' + again.id + '/accept', { version: again.version });
        const ac = await call(a, '/friends/requests', {
          by: 'email',
          value: 'refine-c@example.test',
        });
        await call(c, '/friends/' + ac.id + '/accept', { version: ac.version });
      },
    );
    const date = (n) => new Date(anchor + n * 86400000).toISOString().slice(0, 10);
    const competitions = [];
    const create = async (type, metric, target) => {
      const row = await call(a, '/competitions', {
        title: 'Refined ' + metric + ' ' + randomUUID(),
        type,
        metric,
        ...(target ? { target } : {}),
        startDate: date(1),
        endDate: date(2),
        timezone: 'Africa/Casablanca',
      });
      for (const p of [b, c]) {
        await call(a, '/competitions/' + row.id + '/invitations', {
          userId: p.context.userId,
          version: row.version,
        });
        await call(p, '/competitions/' + row.id + '/accept', { version: row.version });
      }
      competitions.push(row);
      return row;
    };
    const taskRace = await create('race', 'tasks', 1),
      xpRace = await create('race', 'xp', 5),
      challenge = await create('challenge', 'goals');
    const boundary = await call(a, '/notifications/victories/boundary');
    const p = await call(a, '/weekly-plans/planning/preview', {
      requestId: randomUUID(),
      kind: 'create-plan',
      date: date(1),
      plan: {
        title: 'Refinement research',
        tasks: [
          {
            id: 'victory',
            title: 'Independent synthetic research',
            date: date(1),
            estimatedMinutes: 10,
            xpReward: 5,
            priority: 'medium',
            isOptional: false,
            deliverable: 'Note',
          },
        ],
      },
    });
    const plan = await call(a, '/weekly-plans/planning/confirm', {
      command: p.command,
      revision: p.revision,
      digest: p.digest,
    });
    h.clock.instant = anchor + 86400000;
    await t.test(
      'one legitimate research action yields multiple authoritative wins with durable cross-tab deduplication',
      async () => {
        await call(
          a,
          '/weekly-plans/' + plan.plans[0].id + '/tasks/victory/complete',
          { actualMinutes: 10 },
          { method: 'PATCH' },
        );
        h.clock.instant++;
        const pending = await call(
          a,
          '/notifications?page=100&pageSize=1&victorySince=' + encodeURIComponent(boundary.since),
        );
        assert.equal(
          pending.items.length,
          0,
          'pending detection is independent of the visible page',
        );
        assert.equal(
          pending.victoryPending,
          true,
          'pending hint includes unfinalized owned targets',
        );
        const results = await Promise.all([
          call(a, '/notifications/victories/claim', boundary),
          call(a, '/notifications/victories/claim', boundary),
        ]);
        const wins = results.flatMap((r) => r.items);
        assert.equal(wins.length, 2);
        assert.equal(new Set(wins.map((w) => w.id)).size, 2);
        assert.deepEqual(
          new Set(wins.map((w) => w.competitionId)),
          new Set([taskRace.id, xpRace.id]),
        );
        const profile = await db.collection('social_profiles').findOne({ _id: a.context.userId });
        assert.equal((await call(a, '/notifications/victories/claim', boundary)).items.length, 0);
        assert.equal(
          (await db.collection('social_profiles').findOne({ _id: a.context.userId })).fence,
          profile.fence,
          'an empty claim must not enter the guarded social write/fence path',
        );
        assert.equal(
          (await call(a, '/notifications?victorySince=' + encodeURIComponent(boundary.since)))
            .victoryPending,
          false,
        );
        assert.equal((await call(b, '/notifications/victories/claim', boundary)).items.length, 0);
        const historical = await call(a, '/notifications/victories/boundary');
        assert.equal((await call(a, '/notifications/victories/claim', historical)).items.length, 0);
        const completed = (await call(a, '/notifications')).items.filter(
          (n) => n.type === 'competition-completed',
        );
        assert.ok(completed.some((n) => n.title.startsWith('You won ')));
        assert.ok(completed.every((n) => n.description));
      },
    );
    await t.test(
      'active creator can leave with two remaining; fewer than two cancels without research changes',
      async () => {
        const service = h.get(
          'modules/competitions/business/services/competitions.service',
          'CompetitionsService',
        );
        await service.process(challenge.id);
        const xp = JSON.stringify(await db.collection('xp_transactions').find().toArray()),
          activity = JSON.stringify(await db.collection('daily_activity').find().toArray());
        await call(a, '/competitions/' + challenge.id + '/withdraw', {});
        const latest = await call(b, '/competitions/' + challenge.id);
        assert.equal(latest.state, 'active');
        assert.equal(latest.rankedCount, 2);
        assert.equal(latest.participants.find((p) => p.userId === a.context.userId).rank, null);
        await call(b, '/competitions/' + challenge.id + '/withdraw', {});
        assert.equal((await call(c, '/competitions/' + challenge.id)).state, 'cancelled');
        assert.equal(JSON.stringify(await db.collection('xp_transactions').find().toArray()), xp);
        assert.equal(
          JSON.stringify(await db.collection('daily_activity').find().toArray()),
          activity,
        );
      },
    );
    await t.test('claim authentication/CSRF/input authority remain enforced', async () => {
      assert.equal((await h.client().request('/notifications/victories/boundary')).status, 401);
      assert.equal((await a.client.request('/notifications?victorySince=bad')).status, 400);
      assert.equal(
        (await a.client.request('/notifications/victories/claim', { since: 'bad' })).status,
        400,
      );
      assert.equal(
        (
          await a.client.request('/notifications/victories/claim', boundary, {
            headers: { 'X-CSRF-Token': 'bad' },
          })
        ).status,
        403,
      );
    });
  } finally {
    await h.close();
  }
});

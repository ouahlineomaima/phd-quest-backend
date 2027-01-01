const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('./helpers.cjs');
test('10.4 enforced new agreements, preserved legacy consent, invitation counts and grouped ledger pagination', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  h.clock.instant = Date.parse('2026-12-20T12:00:00Z');
  const a = await h.actor('final-a@example.test'),
    b = await h.actor('final-b@example.test'),
    d = await h.actor('final-d@example.test');
  const init = h.get(
    'modules/research-initialization/business/services/research-initialization.service',
    'ResearchInitializationService',
  );
  await init.chooseEmpty(a.context);
  await init.chooseEmpty(b.context);
  const svc = h.get(
      'modules/competitions/business/services/competitions.service',
      'CompetitionsService',
    ),
    rewards = h.get('modules/challenges/business/services/challenges.service', 'ChallengesService');
  const fields = {
    title: 'Named competition',
    type: 'challenge',
    metric: 'xp',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    timezone: a.context.identity.user.timezone,
  };
  await assert.rejects(
    () =>
      svc.create(a.context.identity, {
        ...fields,
        mode: 'high-stakes',
        lastPlacePenalty: false,
        acceptHighStakes: true,
      }),
    /includes/,
  );
  await assert.rejects(
    () => svc.create(a.context.identity, { ...fields, mode: 'classic', lastPlacePenalty: true }),
    /Classic/,
  );
  const c = await svc.create(a.context.identity, {
    ...fields,
    mode: 'high-stakes',
    acceptHighStakes: true,
  });
  assert.equal(c.rewardPolicy.lastPlacePenalty, true);
  assert.equal(c.rewardPolicy.version, 'competition-rewards-v2');
  assert.equal((await svc.detail(a.context.identity, c.id)).invitationCount, 0);
  const friends = h.get('modules/friends/business/services/friends.service', 'FriendsService');
  const pair = await friends.request(a.context.identity, {
    by: 'email',
    value: 'final-b@example.test',
  });
  await friends.action(b.context.identity, pair.id ?? pair._id, 'accept', pair.version);
  await svc.invite(a.context.identity, c.id, b.context.userId, c.version);
  assert.equal((await svc.detail(a.context.identity, c.id)).invitationCount, 1);
  const second = await friends.request(a.context.identity, {
    by: 'email',
    value: 'final-d@example.test',
  });
  await friends.action(d.context.identity, second.id, 'accept', second.version);
  await svc.invite(a.context.identity, c.id, d.context.userId, c.version);
  assert.equal((await svc.detail(a.context.identity, c.id)).invitationCount, 2);
  assert.equal(
    (await svc.list(a.context.identity, { list: 'upcoming', page: 1, pageSize: 5 })).items[0]
      .invitationCount,
    2,
  );
  await h.connection.collection('competitions').updateOne(
    { _id: c.id },
    {
      $set: {
        'rewardPolicy.version': 'competition-rewards-v1',
        'rewardPolicy.lastPlacePenalty': false,
      },
    },
  );
  await svc.edit(a.context.identity, c.id, {
    ...fields,
    title: 'Renamed competition',
    mode: 'high-stakes',
    rewards: [3, 2, 1],
    lastPlacePenalty: false,
    version: 1,
  });
  const preserved = await svc.detail(a.context.identity, c.id);
  assert.equal(preserved.rewardPolicy.lastPlacePenalty, false);
  assert.equal(preserved.rewardPolicy.version, 'competition-rewards-v1');
  const {
    createCompetitionPenalty,
  } = require('../../dist-auth/modules/challenges/business/services/reward-accounting');
  await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
    createCompetitionPenalty(h.connection, s, a.context, c.id, 'Old title', h.clock.now()),
  );
  const { Types } = require('mongoose');
  for (let i = 0; i < 7; i++)
    await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
      h.connection.collection('xp_transactions').insertOne(
        {
          workspaceId: new Types.ObjectId(a.context.workspaceId),
          userId: new Types.ObjectId(a.context.userId),
          sourceType: 'task_completion',
          sourceId: 'final:' + i,
          amount: 10,
          awardedAt: h.clock.now(),
        },
        { session: s },
      ),
    );
  const page = await rewards.rewards({ page: 1, pageSize: 5 }, a.context);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].kind, 'penalty');
  assert.equal(page.items[0].source, 'Renamed competition');
  assert.equal(page.items[0].paidXp, 70);
  assert.equal(page.items[0].remainingXp, 30);
  const one = await rewards.rewardPayments(page.items[0].id, { page: 1, pageSize: 5 }, a.context),
    two = await rewards.rewardPayments(page.items[0].id, { page: 2, pageSize: 5 }, a.context);
  assert.equal(one.pagination.total, 7);
  assert.equal(one.items.length, 5);
  assert.equal(two.items.length, 2);
  assert.equal(new Set([...one.items, ...two.items].map((r) => r.id)).size, 7);
  await assert.rejects(
    () => rewards.rewardPayments(page.items[0].id, { page: 1, pageSize: 5 }, b.context),
    /Not Found/,
  );
  await h.connection.collection('competitions').deleteOne({ _id: c.id });
  assert.equal(
    (await rewards.rewards({ page: 1, pageSize: 5 }, a.context)).items[0].source,
    'Old title',
  );
  assert.equal(
    await h.connection
      .collection('personal_challenge_credits')
      .countDocuments({ kind: 'xp-deduction', userId: a.context.userId }),
    7,
  );
});

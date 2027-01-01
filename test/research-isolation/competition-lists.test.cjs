const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('competition HTTP lists accept empty results and preserve viewer/global ranks beyond the member sample', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  h.clock.instant = Date.parse('2026-12-20T12:00:00Z');
  const a = await h.actor('list-regression@example.test'),
    b = await h.actor('list-isolation@example.test');
  const svc = h.get(
    'modules/competitions/business/services/competitions.service',
    'CompetitionsService',
  );
  const list = async (type, actor = a) => {
    const r = await actor.client.request('/competitions?list=' + type + '&page=1&pageSize=5');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  for (const type of ['active', 'upcoming', 'invitations', 'history'])
    assert.equal((await list(type)).pagination.total, 0);
  const c = await svc.create(a.context.identity, {
    title: 'List regression',
    type: 'challenge',
    metric: 'xp',
    startDate: '2026-12-21',
    endDate: '2026-12-21',
    timezone: a.context.identity.user.timezone,
  });
  const upcoming = await list('upcoming');
  assert.equal(upcoming.items[0].id, c.id);
  assert.equal(upcoming.items[0].currentUser.rank, null);
  const now = h.clock.now();
  await h.connection.collection('competition_members').insertMany(
    Array.from({ length: 64 }, (_, i) => {
      const userId = (i + 1).toString(16).padStart(24, '0');
      return {
        _id: c.id + ':' + userId,
        competitionId: c.id,
        userId,
        workspaceId: new Types.ObjectId().toHexString(),
        status: 'accepted',
        version: 1,
        invitedAt: now,
        acceptedAt: now,
        withdrawnAt: null,
        score: 1000 - i,
        targetAchievedAt: null,
      };
    }),
  );
  h.clock.instant = Date.parse('2026-12-21T12:00:00Z');
  const active = await list('active'),
    row = active.items[0];
  assert.equal(row.participantCount, 65);
  assert.equal(row.currentUser.rank, 65);
  assert.equal(row.currentUser.score, 0);
  assert.equal(row.leadingScore, 1000);
  assert.equal(row.rankedCount, 65);
  for (const type of ['active', 'upcoming', 'invitations', 'history'])
    assert.equal((await list(type, b)).pagination.total, 0);
  await h.connection.collection('competitions').updateOne(
    { _id: c.id },
    {
      $set: {
        state: 'completed',
        reason: 'deadline',
        completedAt: h.clock.now(),
        rewardSettlement: {
          phase: 'complete',
          cursor: '',
          cutoff: h.clock.now(),
          inclusive: false,
        },
      },
    },
  );
  const history = await list('history');
  assert.equal(history.items[0].id, c.id);
  assert.equal(history.items[0].participantCount, 65);
  assert.equal((await list('active')).pagination.total, 0);
});

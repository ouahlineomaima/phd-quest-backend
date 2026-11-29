const { test } = require('node:test');
const { legacyHarness } = require('../research-isolation/legacy.cjs');

const assert = require('node:assert/strict');

const {
  GoalsRepository,
} = require('../../dist-auth/modules/goals/persistence/repositories/goals.repository');
const { GoalsService } = require('../../dist-auth/modules/goals/business/services/goals.service');
test('manual goal lifecycle regression', async () => {
  const own = await legacyHarness({ seed: false }),
    connection = own.connection,
    namespace = connection.name;
  const _model = connection.model('Goal'),
    _repository = own.app.get(GoalsRepository),
    service = own.app.get(GoalsService);
  try {
    await assert.rejects(
      service.create({ title: 'Invalid date', type: 'research', targetDate: '2026-02-30' }),
      (e) => e.getStatus() === 400,
    );
    await assert.rejects(
      service.create({ title: 'Missing plan', type: 'weekly', relatedWeekId: '2026-11-15' }),
      (e) => e.getStatus() === 400,
    );
    await assert.rejects(
      service.create({ title: 'Missing chapter', type: 'research', relatedRoadmapLevel: 1 }),
      (e) => e.getStatus() === 400,
    );
    const goal = await service.create({
      title: 'Independent goal',
      type: 'monthly',
      targetDate: '2026-12-31',
    });
    await service.edit(goal.id, { title: 'Edited goal', targetDate: null });
    assert.equal((await service.list({}))[0].title, 'Edited goal');
    const completed = await service.transition(goal.id, 'complete');
    assert.ok(completed.firstCompletedAt);
    const repeat = await service.transition(goal.id, 'complete');
    assert.deepEqual(repeat.completedAt, completed.completedAt);
    const reopened = await service.transition(goal.id, 'reopen');
    assert.equal(reopened.completedAt, null);
    assert.deepEqual(reopened.firstCompletedAt, completed.firstCompletedAt);
    await service.transition(goal.id, 'archive');
    await service.transition(goal.id, 'archive');
    await assert.rejects(service.transition(goal.id, 'reopen'), (e) => e.getStatus() === 409);
    await assert.rejects(
      service.edit(goal.id, { title: 'Overwrite' }),
      (e) => e.getStatus() === 409,
    );
    assert.equal((await service.list({ status: 'archived', type: 'monthly' })).length, 1);
    assert.equal(await connection.collection('xp_transactions').countDocuments(), 0);
    console.log(
      'PASS goals: date/reference validation, independent creation, edit, completion idempotency, reopen history, archive policy, filters, no XP.',
    );
  } finally {
    assert.equal(connection.name, namespace);
    assert.match(namespace, /^phd_quest_auth_test_[a-f0-9]{32}$/);
    await own.cleanup();
  }
});

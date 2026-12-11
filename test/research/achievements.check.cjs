const { test } = require('node:test');
const assert = require('node:assert/strict');
const { legacyHarness } = require('../research-isolation/legacy.cjs');
const {
  AchievementsService,
} = require('../../dist-auth/modules/achievements/business/services/achievements.service');
const { ApplicationClock } = require('../../dist-auth/common/application-clock');
test('achievement evidence, scoped concurrent reconciliation and immutable unlock history', async () => {
  const own = await legacyHarness();
  const connection = own.connection,
    service = own.app.get(AchievementsService);
  let instant = new Date('2026-11-15T12:00:00Z');
  own.app.get(ApplicationClock).now = () => new Date(instant);
  try {
    assert.equal((await service.read()).filter((a) => a.unlockedAt).length, 0);
    await connection.collection('weekly_plans').insertOne({ weekId: '2026-11-15', tasks: [] });
    await connection.collection('daily_activity').insertOne({
      date: '2026-11-15',
      events: Array.from({ length: 12 }, () => ({ sourceId: 'same-task' })),
    });
    await connection.collection('roadmap_levels').deleteMany({});
    await connection.collection('roadmap_levels').insertOne({
      levelNumber: 1,
      status: 'current',
      checkpoints: [{ completed: false, validatedAt: null, firstValidatedAt: instant }],
    });
    await connection
      .collection('goals')
      .insertOne({ status: 'active', completedAt: null, firstCompletedAt: instant });
    const before = await service.refresh();
    assert.equal(before.filter((a) => a.unlockedAt).length, 4);
    assert.equal(before.find((a) => a.code === 'ten_tasks').unlockedAt, null);
    assert.equal((await service.read()).find((a) => a.code === 'ten_tasks').progress.current, 1);
    await connection.collection('daily_activity').insertOne({
      date: '2026-11-16',
      events: Array.from({ length: 10 }, (_, i) => ({ sourceId: 'task-' + i })),
    });
    await connection
      .collection('roadmap_levels')
      .updateOne({ levelNumber: 1 }, { $set: { status: 'completed' } });
    await connection
      .collection('xp_transactions')
      .insertOne({ sourceType: 'task_completion', sourceId: 'synthetic-award', amount: 100 });
    await connection
      .collection('daily_activity')
      .updateMany(
        {},
        { $set: { taskCompletionCount: 1, firstActivityAt: instant, lastActivityAt: instant } },
      );
    for (let day = 17; day <= 21; day++)
      await connection
        .collection('daily_activity')
        .insertOne({ date: '2026-11-' + day, taskCompletionCount: 1, events: [] });
    instant = new Date('2026-11-21T12:00:00Z');
    await connection
      .collection('daily_activity')
      .updateMany({}, { $set: { firstActivityAt: instant, lastActivityAt: instant } });
    const [first, repeat] = await Promise.all([service.refresh(), service.refresh()]);
    assert.equal(first.filter((a) => a.unlockedAt).length, 8);
    assert.deepEqual(
      first.map((a) => a.unlockedAt),
      repeat.map((a) => a.unlockedAt),
    );
    instant = new Date('2026-12-01T12:00:00Z');

    await own.app.restart();
    const after = await own.app.get(AchievementsService).read();
    assert.deepEqual(
      first.map((a) => a.unlockedAt),
      after.map((a) => a.unlockedAt),
    );
    assert.equal(await connection.model('Achievement').countDocuments(), 8);
    assert.equal(await connection.collection('xp_transactions').countDocuments(), 1);
    console.log(
      'PASS achievements: initial locked state, distinct task history, corrected checkpoint/reopened goal evidence, all eight conditions, concurrent reconciliation, preserved unlock dates, no additional XP.',
    );
  } finally {
    await own.cleanup();
  }
});

const { test } = require('node:test');
const { legacyHarness } = require('../research-isolation/legacy.cjs');

const assert = require('node:assert/strict');

const mongoose = require('mongoose');

const {
  XP_TRANSACTION_MODEL,
} = require('../../dist-auth/modules/gamification/persistence/models/xp-transaction.model');
const {
  DAILY_ACTIVITY_MODEL,
} = require('../../dist-auth/modules/daily-activity/persistence/models/daily-activity.model');
const {
  WeeklyPlansRepository,
} = require('../../dist-auth/modules/weekly-plans/persistence/repositories/weekly-plans.repository');
const {
  GamificationRepository,
} = require('../../dist-auth/modules/gamification/persistence/repositories/gamification.repository');
const {
  DailyActivityRepository,
} = require('../../dist-auth/modules/daily-activity/persistence/repositories/daily-activity.repository');
const {
  DailyActivityService,
} = require('../../dist-auth/modules/daily-activity/business/services/daily-activity.service');
const {
  GamificationService,
} = require('../../dist-auth/modules/gamification/business/services/gamification.service');
const {
  TaskProgressService,
} = require('../../dist-auth/modules/weekly-plans/business/services/task-progress.service');

const {
  weeklyProgress,
} = require('../../dist-auth/modules/weekly-plans/business/services/weekly-progress');

test('task completion transactional regression', async () => {
  const own = await legacyHarness();
  const connection = own.connection,
    namespace = connection.name;
  const plans = own.app.get(WeeklyPlansRepository),
    ledgerModel = connection.model(XP_TRANSACTION_MODEL),
    dailyModel = connection.model(DAILY_ACTIVITY_MODEL);
  const _ledger = own.app.get(GamificationRepository),
    _activityRepo = own.app.get(DailyActivityRepository),
    daily = own.app.get(DailyActivityService),
    gam = own.app.get(GamificationService),
    service = own.app.get(TaskProgressService);
  let instant = new Date('2026-11-15T12:00:00Z');
  own.app.get(require('../../dist-auth/common/application-clock').ApplicationClock).now = () =>
    new Date(instant);
  try {
    const input = require('../../docs/contracts/weekly-plan.v1.example.json');
    const fixture = structuredClone(input);
    fixture.title = 'Owned transaction test';
    fixture.tasks.push(
      { ...fixture.tasks[0], id: 'zero', xpReward: 0 },
      { ...fixture.tasks[0], id: 'rollback' },
    );
    const saved = await plans.insert(fixture),
      id = saved.id,
      task = fixture.tasks[0].id;
    const concurrent = await Promise.all(
      Array.from({ length: 5 }, () => service.change(id, task, 'complete', 35)),
    );
    assert.equal(concurrent.filter((item) => item.changed).length, 1);
    assert.equal(
      concurrent.reduce((sum, item) => sum + item.xpAwarded, 0),
      10,
    );
    assert.equal(await ledgerModel.countDocuments(), 1);
    assert.equal((await dailyModel.findOne()).taskCompletionCount, 1);
    const repeat = await service.change(id, task, 'complete', 99);
    assert.equal(repeat.changed, false);
    assert.equal(repeat.plan.tasks[0].actualMinutes, 35);
    const reopened = await service.change(id, task, 'reopen');
    assert.equal(reopened.plan.tasks[0].completedAt, null);
    assert.equal(reopened.gamification.totalXp, 10);
    assert.equal(reopened.gamification.todayActivity.taskCompletionCount, 1);
    instant = new Date('2026-11-16T00:00:00Z');
    const again = await service.change(id, task, 'complete');
    assert.equal(again.xpAwarded, 0);
    assert.equal(again.gamification.currentStreak, 2);
    assert.equal(again.plan.tasks[0].firstCompletedAt, '2026-11-15T12:00:00.000Z');
    await service.change(id, 'zero', 'complete');
    assert.equal(await ledgerModel.countDocuments(), 1);
    await service.change(id, 'zero', 'reopen');
    await service.change(id, 'zero', 'complete');
    assert.equal(await ledgerModel.countDocuments(), 1);
    assert.equal((await gam.summary()).currentStreak, 2);
    assert.equal((await gam.summary()).todayActivity.taskCompletionCount, 3);
    const original = daily.record.bind(daily);
    daily.record = async (event, session) => {
      await original(event, session);
      throw new Error('Injected activity failure');
    };
    const before = await gam.summary();
    await assert.rejects(service.change(id, 'rollback', 'complete'), /Injected activity failure/);
    daily.record = original;
    assert.equal(
      (await plans.findById(id)).tasks.find((item) => item.id === 'rollback').status,
      'pending',
    );
    assert.equal(await ledgerModel.countDocuments(), 1);
    assert.deepEqual(await gam.summary(), before);
    await assert.rejects(
      service.change(id, 'missing', 'complete'),
      (error) => error.getStatus() === 404,
    );
    await assert.rejects(
      service.change(new mongoose.Types.ObjectId().toString(), task, 'complete'),
      (error) => error.getStatus() === 404,
    );
    assert.equal(weeklyProgress({ tasks: [] }, 0).completionPercent, 0);
    const progress = await service.read(id);
    assert.equal(progress.weeklyProgress.totalTasks, 4);
    assert.equal(progress.weeklyProgress.completedTasks, 2);
    assert.equal(progress.weeklyProgress.completionPercent, 50);
    instant = new Date('2026-11-18T12:00:00Z');
    assert.equal((await gam.summary()).currentStreak, 0);
    assert.equal((await gam.summary()).longestStreak, 2);
    const events = await dailyModel.findOne({ date: '2026-11-15' });
    assert.equal(events.events[0].occurredAt.toISOString(), '2026-11-15T12:00:00.000Z');
    const other = structuredClone(fixture);
    other.weekId = other.startDate = '2026-11-22';
    other.endDate = '2026-11-28';
    other.tasks.forEach((task) => (task.date = '2026-11-22'));
    const second = await plans.insert(other);
    instant = new Date('2026-11-20T12:00:00Z');
    await Promise.all([
      service.change(id, 'rollback', 'complete'),
      service.change(second.id, task, 'complete'),
    ]);
    assert.equal((await dailyModel.findOne({ date: '2026-11-20' })).taskCompletionCount, 2);
    assert.equal((await gam.summary()).totalXp, 30);
    assert.equal(await ledgerModel.countDocuments(), 3);
    console.log(
      'PASS: concurrent/repeated completion, immutable rewards, reopen/recompletion, zero XP, atomic rollback, real-date activity, history, streak gaps, and persisted weekly progress.',
    );
  } finally {
    assert.equal(connection.name, namespace);
    assert.match(namespace, /^phd_quest_auth_test_[a-f0-9]{32}$/);
    await own.cleanup();
  }
});

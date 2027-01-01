const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');

test('13.1/13.2 scoped workload aggregation, read contracts and guarded import projection', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('workload-a@example.test');
  const b = await h.actor('workload-b@example.test');
  h.clock.instant = Date.parse('2027-01-06T12:00:00Z');
  const model = h.connection.model('WeeklyPlan');
  const service = h.get(
    'modules/weekly-plans/business/services/workload.service',
    'WorkloadService',
  );
  const snapshot = () => service.read({}, a.context);
  const init = h.get(
    'modules/research-initialization/business/services/research-initialization.service',
    'ResearchInitializationService',
  );
  await init.chooseEmpty(a.context);
  await init.chooseEmpty(b.context);
  const task = (id, estimatedMinutes = 30, actualMinutes = 60, status = 'completed') => ({
    id,
    title: 'Synthetic ' + id,
    date: '2026-12-13',
    estimatedMinutes,
    actualMinutes,
    status,
    xpReward: 0,
    priority: 'medium',
    isOptional: false,
    deliverable: 'Evidence',
    completedAt: status === 'completed' ? new Date('2026-12-14T12:00:00Z') : null,
  });
  const plan = async (weekId, tasks, capacityMinutes = 400) => {
    const end = new Date(Date.parse(weekId + 'T12:00:00Z') + 6 * 86400000)
      .toISOString()
      .slice(0, 10);
    return model.create({
      workspaceId: new Types.ObjectId(a.context.workspaceId),
      schemaVersion: 1,
      weekId,
      startDate: weekId,
      endDate: end,
      title: 'Synthetic workload',
      objectives: [],
      capacityMinutes,
      tasks: tasks.map((v) => ({ ...v, date: weekId })),
    });
  };
  for (const week of ['2024-01-07', '2026-12-13', '2026-12-20'])
    await plan(
      week,
      Array.from({ length: 5 }, (_, i) => task('t' + i)),
    );
  await model.updateOne(
    { workspaceId: new Types.ObjectId(a.context.workspaceId), weekId: '2026-12-20' },
    { $push: { tasks: task('pending', 30, 120, 'pending') } },
  );
  // Malformed legacy observations are intentionally injected into this owned database only.
  await h.connection.collection('weekly_plans').updateOne(
    { workspaceId: new Types.ObjectId(a.context.workspaceId), weekId: '2026-12-20' },
    {
      $push: {
        tasks: {
          $each: [
            task('zero', 30, 0),
            task('invalid', 0, 50),
            task('negative', 30, -1),
            task('text', 30, '90'),
            task('nan', 30, NaN),
            { ...task('missing'), actualMinutes: null },
          ],
        },
      },
    },
  );
  await plan('2027-01-03', [task('partial', 100, 40, 'pending'), task('done', 50, 60)], 250);
  await plan('2027-01-10', [task('future', 200, 0, 'pending')], 400);
  const read = async (query = '', actor = a) => {
    const r = await actor.client.request('/weekly-plans/workload' + query);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  await t.test(
    'all historical weeks contribute, invalid/incomplete/current/future observations do not',
    async () => {
      const r = await read('?from=2026-12-01&to=2027-01-02');
      assert.equal(r.estimation.factor, 2);
      assert.equal(r.estimation.eligibleTaskCount, 15);
      assert.equal(r.estimation.eligibleWeekCount, 3);
      assert.equal(r.estimation.estimatedMinutes, 450);
      assert.equal(r.estimation.actualMinutes, 900);
      assert.equal(r.trends.length, 2);
      assert.equal(r.trends[1].pairedActualMinutes, 300);
      assert.equal(r.trends[1].actualMinutes, 470);
      assert.equal(r.plan.forecastMinutes, 260);
      assert.equal(r.plan.actualMinutes, 100);
      assert.equal(r.estimatedPlanningBudgetMinutes, 125);
      assert.equal(r.plan.suggestedEstimatedBudgetMinutes, 75);
    },
  );
  await t.test(
    'chart filtering never changes the global factor and historical plans have no forecast',
    async () => {
      const r = await read('?date=2024-01-07&from=2024-01-01&to=2024-01-31');
      assert.equal(r.estimation.eligibleTaskCount, 15);
      assert.equal(r.estimation.factor, 2);
      assert.equal(r.trends.length, 1);
      assert.equal(r.plan.unavailableReason, 'historical');
      assert.equal(r.plan.forecastMinutes, null);
    },
  );
  await t.test(
    'saved capacity, Research Preferences default and hypothetical zero capacity are preserved',
    async () => {
      const prefs = h.get(
        'modules/research-preferences/business/services/research-preferences.service',
        'ResearchPreferencesService',
      );
      const current = await prefs.get(a.context);
      await prefs.save(
        { revision: current.revision, weeklyCapacityMinutes: 480, mode: 'daily', restDays: 0 },
        a.context,
      );
      assert.equal((await read('?date=2027-01-10&capacityMinutes=0')).plan.capacityMinutes, 400);
      assert.equal((await read('?date=2027-01-17')).plan.capacityMinutes, 480);
      assert.equal((await read('?date=2027-01-17&capacityMinutes=0')).plan.capacityMinutes, 0);
      assert.deepEqual((await read('?date=2027-01-10')).plan.warnings, []);
    },
  );
  await t.test(
    'fresh state reflects reopening, historical edits and rescheduling without receipt duplication',
    async () => {
      const original = await model
        .findOne({ workspaceId: new Types.ObjectId(a.context.workspaceId), weekId: '2024-01-07' })
        .lean();
      await model.updateOne({ _id: original._id }, { $set: { 'tasks.0.status': 'pending' } });
      assert.equal((await snapshot()).estimation.eligibleTaskCount, 14);
      await model.updateOne(
        { _id: original._id },
        {
          $set: {
            'tasks.0.status': 'completed',
            'tasks.0.actualMinutes': 90,
            'tasks.0.date': '2024-01-08',
          },
        },
      );
      assert.equal((await snapshot()).estimation.eligibleTaskCount, 15);
      assert.equal((await snapshot()).estimation.actualMinutes, 930);
      // Restoring the exact retained record replaces its observation; no cached duplicate survives.
      await model.replaceOne({ _id: original._id }, original);
      assert.equal((await snapshot()).estimation.actualMinutes, 900);
    },
  );
  await t.test('authenticated isolation and invalid query rejection', async () => {
    const other = await read('', b);
    assert.equal(other.estimation.eligibleTaskCount, 0);
    assert.equal(other.plan.forecastMinutes, null);
    assert.equal((await h.client().request('/weekly-plans/workload')).status, 401);
    for (const query of [
      { date: '2027-02-30' },
      { to: 'invalid' },
      { from: '2024-01-01', to: '2027-01-01' },
      { capacityMinutes: '-1' },
      { capacityMinutes: 'Infinity' },
    ])
      await assert.rejects(
        async () => service.read(query, a.context),
        (e) => e.getStatus() === 400,
      );
    assert.equal((await a.client.request('/weekly-plans/workload?date=x&date=y')).status, 400);
    await assert.rejects(async () =>
      service.read({}, { ...a.context, identity: b.context.identity }),
    );
  });
  await t.test(
    'import forecast uses merged authoritative tasks and remains advisory and read-only',
    async () => {
      const before = await h.connection
        .collection('weekly_plans')
        .find({})
        .sort({ _id: 1 })
        .toArray();
      const control = await h.connection
        .collection('_application_control')
        .find({})
        .sort({ _id: 1 })
        .toArray();
      const result = await a.client.request('/weekly-plans/planning/preview', {
        requestId: randomUUID(),
        kind: 'import',
        importedPlan: {
          schemaVersion: 2,
          weekId: '2027-01-10',
          startDate: '2027-01-10',
          endDate: '2027-01-16',
          title: 'Synthetic advisory import',
          tasks: [
            {
              id: 'added',
              date: '2027-01-10',
              title: 'New task',
              estimatedMinutes: 30,
              xpReward: 0,
              priority: 'medium',
              isOptional: false,
              deliverable: 'Result',
            },
          ],
        },
      });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.canConfirm, true, JSON.stringify(result.body.issues));
      assert.equal(result.body.workloadAnalytics.estimation.factor, 2);
      assert.equal(result.body.workloadAnalytics.plans[0].forecastMinutes, 460);
      assert.deepEqual(result.body.workloadAnalytics.plans[0].warnings, ['FORECAST_OVER_CAPACITY']);
      assert.match(result.body.digest, /^[a-f0-9]{64}$/);
      await read();
      assert.deepEqual(
        await h.connection.collection('weekly_plans').find({}).sort({ _id: 1 }).toArray(),
        before,
      );
      assert.deepEqual(
        await h.connection.collection('_application_control').find({}).sort({ _id: 1 }).toArray(),
        control,
      );
    },
  );
});

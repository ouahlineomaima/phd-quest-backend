const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  ActivityService,
} = require('../../dist-auth/modules/activity/business/services/activity.service');
const { ActivityEventsQuery } = require('../../dist-auth/modules/activity/api/dtos/activity.dto');
const {
  activityDate,
  activityDates,
  dayBoundaries,
} = require('../../dist-auth/modules/activity/business/services/activity-calendar');
const { localDateAt } = require('../../dist-auth/common/application-clock');
const { streaks } = require('../../dist-auth/modules/daily-activity/business/services/streaks');
const date = (value) => new Date(value);
const ok = (response) => {
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body;
};

test('strict dates, inclusive range limit, leap years and year boundaries', () => {
  for (const invalid of [
    '2026-02-29',
    '2024-02-30',
    '2026-1-01',
    '2026-01-01T00:00:00Z',
    '1899-12-31',
    '9999-01-01',
  ])
    assert.throws(() => activityDate(invalid), { status: 400 });
  assert.equal(activityDates('2024-01-01', '2024-12-31').length, 366);
  assert.equal(activityDates('2026-01-01', '2026-12-31').length, 365);
  assert.deepEqual(activityDates('2026-12-31', '2027-01-02'), [
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ]);
  assert.throws(() => activityDates('2024-01-01', '2025-01-01'), { status: 400 });
  assert.throws(() => activityDates('2026-12-02', '2026-12-01'), { status: 400 });
});
test('Node IANA midnight boundaries preserve attribution across offset changes', () => {
  for (const [timezone, days] of [
    ['Africa/Casablanca', ['2026-02-14', '2026-02-15', '2026-02-16']],
    ['America/New_York', ['2026-03-07', '2026-03-08', '2026-03-09']],
    ['America/New_York', ['2026-10-31', '2026-11-01', '2026-11-02']],
  ]) {
    const boundaries = dayBoundaries(days, timezone);
    days.forEach((day, i) => {
      assert.equal(localDateAt(boundaries[i], timezone), day);
      assert.ok(localDateAt(new Date(boundaries[i].getTime() - 1), timezone) < day);
    });
    assert.ok(boundaries.every((b, i) => !i || b > boundaries[i - 1]));
  }
});

test(
  'isolated Activity API, historical semantics and database pagination',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    h.clock.instant = Date.parse('2026-12-07T12:00:00Z');
    const a = await h.actor('activity-a@example.test');
    const b = await h.actor('activity-b@example.test');
    const db = h.connection.db;
    const workspaceId = new Types.ObjectId(a.context.workspaceId);
    const userId = new Types.ObjectId(a.context.userId);
    const personal = { workspaceId, userId };
    const firstAt = new Date(
      dayBoundaries(['2026-12-05'], 'Africa/Casablanca')[0].getTime() + 30 * 60000,
    );
    const secondAt = date('2026-12-06T09:00:00Z');
    const planId = new Types.ObjectId();
    await db.collection('weekly_plans').insertOne({
      _id: planId,
      workspaceId,
      weekId: '2026-11-29',
      title: 'Synthetic history',
      schemaVersion: 1,
      startDate: '2026-11-29',
      endDate: '2026-12-05',
      objectives: [],
      createdAt: secondAt,
      updatedAt: secondAt,
      notes: '',
      tasks: [
        { id: 'read', firstCompletedAt: firstAt, completedAt: null, status: 'pending' },
        { id: 'zero-xp', firstCompletedAt: secondAt, status: 'completed' },
        { id: 'legacy-unknown', completedAt: secondAt, status: 'completed' },
        {
          id: 'today',
          date: '2026-12-07',
          title: 'Zero XP action',
          status: 'pending',
          actualMinutes: 0,
          xpReward: 0,
          estimatedMinutes: 30,
          priority: 'medium',
          isOptional: false,
          deliverable: '',
        },
      ].map((task) => ({
        title: task.id,
        date: '2026-12-05',
        estimatedMinutes: 30,
        actualMinutes: 0,
        xpReward: 0,
        priority: 'medium',
        isOptional: false,
        deliverable: '',
        ...task,
      })),
    });
    await db.collection('weekly_plans').insertOne({
      workspaceId,
      weekId: '2026-12-06',
      tasks: [{ id: 'read', firstCompletedAt: secondAt }],
    }); // Identical task IDs in different weeks are distinct historical identities.
    await db.collection('xp_transactions').insertMany([
      {
        ...personal,
        sourceType: 'task_completion',
        sourceId: '2026-11-29:read',
        awardedAt: firstAt,
        amount: 10,
        description: 'Read a paper',
      },
      {
        ...personal,
        sourceType: 'task_completion',
        sourceId: '2026-11-22:deleted-task',
        awardedAt: date('2026-12-03T10:00:00Z'),
        amount: 7,
        description: 'Retained earning',
      },
      // Same workspace, wrong user must not leak into personally scoped activity.
      {
        workspaceId,
        userId: new Types.ObjectId(b.context.userId),
        sourceType: 'task_completion',
        sourceId: 'foreign',
        awardedAt: firstAt,
        amount: 999,
        description: 'Foreign personal activity',
      },
    ]);
    for (const day of ['2026-12-05', '2026-12-06']) {
      await db.collection('daily_activity').insertOne({
        ...personal,
        date: day,
        taskCompletionCount: 2,
        firstActivityAt: firstAt,
        lastActivityAt: secondAt,
        events: [
          {
            eventId: day,
            sourceId: '2026-11-29:read',
            taskId: 'read',
            planId: planId.toString(),
            occurredAt: secondAt,
          },
        ],
      });
    }
    const focus = (id, changes = {}) => ({
      ...personal,
      sessionId: id,
      kind: 'focus',
      state: 'stopped',
      startedAt: date('2026-12-05T09:00:00Z'),
      endedAt: date('2026-12-05T10:00:00Z'),
      focusedSeconds: 1200,
      taskRef: null,
      taskTitle: null,
      appliedAt: null,
      mode: 'stopwatch',
      ...changes,
    });
    await db.collection('focus_sessions').insertMany(
      [
        focus('independent', {
          effectiveSeconds: 9999,
          break: { state: 'stopped', targetSeconds: 300, confirmedMilliseconds: 300000 },
        }),
        focus('legacy', { state: undefined, kind: undefined, focusedSeconds: 60 }),
        focus('discarded', { discardedAt: secondAt, focusedSeconds: 8000 }),
        focus('standalone-break', { kind: 'break', focusedSeconds: 300 }),
        focus('active', { state: 'running', endedAt: null, focusedSeconds: 500 }),
        ...Array.from({ length: 6 }, (_, i) =>
          focus('page-' + i, { endedAt: secondAt, focusedSeconds: 60 }),
        ),
      ].map((row) =>
        Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined)),
      ),
    );
    await db.collection('goals').insertMany([
      {
        workspaceId,
        title: 'Retained first validation',
        status: 'active',
        firstCompletedAt: secondAt,
        completedAt: null,
      },
      { workspaceId, title: 'Undated legacy goal', status: 'completed' },
    ]);
    await db.collection('roadmap_levels').insertOne({
      workspaceId,
      levelNumber: 0,
      checkpoints: [
        { id: 'validated', title: 'Ready', firstValidatedAt: secondAt, completed: false },
        { id: 'legacy', title: 'Unknown first validation', completed: true, validatedAt: secondAt },
      ],
    });
    const researchNames = [
      'weekly_plans',
      'xp_transactions',
      'daily_activity',
      'focus_sessions',
      'goals',
      'roadmap_levels',
      'achievements',
      '_application_control',
    ];
    const snapshot = async () => {
      const rows = {};
      for (const name of researchNames)
        rows[name] = await db.collection(name).find().sort({ _id: 1 }).toArray();
      return JSON.stringify(rows);
    };
    const before = await snapshot();
    await t.test(
      'authenticated route protection, strict query validation and no cross-workspace leakage',
      async () => {
        assert.equal((await h.client().request('/activity/summary?year=2026')).status, 401);
        for (const path of [
          '/activity/summary',
          '/activity/summary?year=2026.0',
          '/activity/summary?year=1899',
          '/activity/daily?from=2026-02-29&to=2026-03-01',
          '/activity/daily?from=2024-01-01&to=2025-01-01',
          '/activity/daily?from=2026-12-07&to=2026-12-06',
          '/activity/daily/2026-12-07T00:00:00Z',
          '/activity/daily/2026-12-05/events?type=invalid',
          '/activity/daily/2026-12-05/events?page=0',
          '/activity/daily/2026-12-05/events?pageSize=51',
          '/activity/daily/2026-12-05/events?page=1.5',
          '/activity/summary?year=2026&workspaceId=' + b.context.workspaceId,
        ])
          assert.equal((await a.client.request(path)).status, 400, path);
        const empty = ok(await b.client.request('/activity/summary?year=2026'));
        assert.equal(empty.meta.journeyStart.date, null);
        assert.equal(empty.consistency.percentage, null);
        assert.equal(empty.consistency.eligibleDays, 0);
        assert.equal(empty.totals.xpEarned, 0);
        const service = h.app.get(ActivityService);
        await assert.rejects(service.daily('2026-12-05', '2026-12-05', undefined), { status: 403 });
        await assert.rejects(
          service.daily('2026-12-05', '2026-12-05', { ...a.context, permissions: [] }),
          { status: 403 },
        );
      },
    );
    await t.test(
      'first task completions deduplicate ledger and first markers; zero-XP and deleted history retained',
      async () => {
        const body = ok(await a.client.request('/activity/daily?from=2026-12-03&to=2026-12-07'));
        assert.equal(body.totals.xpEarned, 17);
        assert.equal(body.totals.tasksCompleted, 4);
        assert.equal(body.days.find((day) => day.date === '2026-12-05').metrics.tasksCompleted, 1);
        assert.equal(body.days.find((day) => day.date === '2026-12-06').metrics.tasksCompleted, 2);
        assert.equal(body.meta.coverage.completeHistory, false);
        assert.equal(body.meta.coverage.zeroMeaning, 'no-retained-dated-records');
        assert.equal(body.meta.journeyStart.date, '2026-12-03');
        assert.equal(body.meta.journeyStart.basis, 'earliest-retained-activity');
        assert.equal(body.meta.timezone, 'Africa/Casablanca');
      },
    );
    await t.test(
      'measured Focus includes standalone and legacy sessions, excludes corrections, breaks, active and discarded records',
      async () => {
        const body = ok(await a.client.request('/activity/daily/2026-12-05'));
        assert.equal(body.day.metrics.focusSeconds, 1260);
        assert.equal(body.totals.focusSeconds, 1260);
        assert.equal(body.day.metrics.xpEarned, 10);
        assert.equal(body.day.streakEligible, true);
      },
    );
    await t.test(
      'streak rules and consistency use elapsed evidence-based dates; future and earlier years explicit',
      async () => {
        const body = ok(await a.client.request('/activity/summary?year=2026'));
        assert.deepEqual(body.streak, streaks(['2026-12-05', '2026-12-06'], '2026-12-07'));
        assert.deepEqual(body.consistency, { activeDays: 2, eligibleDays: 5, percentage: 40 });
        assert.equal(body.currentWeek.startDate, '2026-12-06');
        const future = ok(await a.client.request('/activity/summary?year=2027'));
        assert.equal(future.consistency.eligibleDays, 0);
        assert.equal(future.consistency.percentage, null);
        const earlier = ok(await a.client.request('/activity/daily/2026-12-01'));
        assert.equal(earlier.day.period, 'before-history');
        assert.equal(earlier.day.metrics, null);
        const later = ok(await a.client.request('/activity/daily/2026-12-08'));
        assert.equal(later.day.period, 'future');
        assert.equal(later.day.streakEligible, null);
        assert.equal(
          ok(await a.client.request('/activity/summary?year=2024')).consistency.eligibleDays,
          0,
        );
      },
    );
    await t.test(
      'goal/checkpoint events require retained first timestamps; latest/undated markers do not invent history',
      async () => {
        const body = ok(await a.client.request('/activity/daily/2026-12-06'));
        assert.equal(body.day.metrics.goalValidations, 1);
        assert.equal(body.day.metrics.checkpointValidations, 1);
        const events = ok(await a.client.request('/activity/daily/2026-12-06/events?type=goal'));
        assert.equal(events.pagination.total, 1);
        assert.equal(events.items[0].label, 'Retained first validation');
      },
    );
    await t.test(
      'database pagination is stable, default five, bounded, filtered and totals independent',
      async () => {
        const one = ok(await a.client.request('/activity/daily/2026-12-05/events?pageSize=1'));
        const two = ok(
          await a.client.request('/activity/daily/2026-12-05/events?pageSize=1&page=2'),
        );
        assert.equal(one.pagination.total, 4);
        assert.equal(one.pagination.totalPages, 4);
        assert.notEqual(one.items[0].id, two.items[0].id);
        const again = ok(await a.client.request('/activity/daily/2026-12-05/events?pageSize=1'));
        assert.deepEqual(again.items, one.items);
        const all = ok(await a.client.request('/activity/daily/2026-12-05/events'));
        assert.equal(all.pagination.pageSize, 5);
        assert.equal(new Set(all.items.map((item) => item.id)).size, 4);
        const filtered = ok(
          await a.client.request('/activity/daily/2026-12-05/events?type=focus&pageSize=1'),
        );
        assert.equal(filtered.pagination.total, 2);
        assert.equal(filtered.items[0].type, 'focus');
        const beyond = ok(await a.client.request('/activity/daily/2026-12-05/events?page=99'));
        assert.equal(beyond.pagination.total, 4);
        assert.deepEqual(beyond.items, []);
        for (const item of all.items)
          assert.deepEqual(
            Object.keys(item).sort(),
            [
              'id',
              'type',
              'occurredAt',
              'label',
              'xpEarned',
              'tasksCompleted',
              'focusSeconds',
            ].sort(),
          );
        const daily = ok(await a.client.request('/activity/daily/2026-12-05'));
        assert.equal(daily.totals.focusSeconds, 1260);
        const many = ok(await a.client.request('/activity/daily/2026-12-06/events'));
        const next = ok(await a.client.request('/activity/daily/2026-12-06/events?page=2'));
        assert.equal(many.pagination.total, 10);
        assert.equal(many.items.length, 5);
        assert.equal(next.items.length, 5);
        assert.equal(new Set([...many.items, ...next.items].map((item) => item.id)).size, 10);
      },
    );
    await t.test(
      'all Activity reads leave research, XP, achievements and revision records byte-identical',
      async () => {
        assert.equal(await snapshot(), before);
      },
    );
    await t.test(
      'disconnected and cross-year streak runs match existing rules, ignoring invalid/future dates',
      async () => {
        const actor = await h.actor('activity-streak@example.test');
        const days = [
          '2024-12-30',
          '2024-12-31',
          '2025-01-01',
          '2026-12-05',
          '2026-12-06',
          '2026-12-08',
          '2026-02-30',
        ];
        await db.collection('daily_activity').insertMany(
          days.map((value) => ({
            workspaceId: new Types.ObjectId(actor.context.workspaceId),
            userId: new Types.ObjectId(actor.context.userId),
            date: value,
            taskCompletionCount: 1,
          })),
        );
        const body = ok(await actor.client.request('/activity/summary?year=2026'));
        assert.deepEqual(body.streak, streaks(days, '2026-12-07'));
        assert.equal(body.meta.journeyStart.date, '2024-12-30');
        assert.equal(body.consistency.activeDays, 2);
        assert.equal(
          body.consistency.eligibleDays,
          activityDates('2026-01-01', '2026-12-07').length,
        );
      },
    );
    await t.test(
      'real task transitions preserve reward/streak rules without double-counting first completions',
      async () => {
        const url = '/weekly-plans/' + planId + '/tasks/today/';
        assert.equal(
          ok(await a.client.request(url + 'complete', {}, { method: 'PATCH' })).xpAwarded,
          0,
        );
        const initial = ok(await a.client.request('/activity/daily/2026-12-07'));
        assert.equal(initial.day.metrics.tasksCompleted, 1);
        assert.equal(initial.day.streakEligible, true);
        ok(await a.client.request(url + 'reopen', {}, { method: 'PATCH' }));
        assert.equal(
          ok(await a.client.request('/activity/daily/2026-12-07')).day.metrics.tasksCompleted,
          1,
        );
        assert.equal(
          ok(await a.client.request(url + 'complete', {}, { method: 'PATCH' })).xpAwarded,
          0,
        );
        const final = ok(await a.client.request('/activity/daily/2026-12-07'));
        assert.equal(final.day.metrics.tasksCompleted, 1);
        assert.equal(final.day.metrics.xpEarned, 0);
        assert.equal(final.streak.currentStreak, 3);
        assert.equal(await db.collection('xp_transactions').countDocuments({ ...personal }), 2);
      },
    );
    await t.test(
      'pagination and daily pipelines return bounded projections and never write',
      async () => {
        const repo = h.app.get(
          require('../../dist-auth/modules/activity/persistence/repositories/activity.repository')
            .ActivityRepository,
        );
        const aggregate = repo.aggregate.bind(repo);
        const captured = [];
        repo.aggregate = (collection, pipeline) => {
          captured.push(pipeline);
          return aggregate(collection, pipeline);
        };
        try {
          await repo.events(
            'all',
            date('2026-12-05T00:00Z'),
            date('2026-12-06T00:00Z'),
            2,
            5,
            a.context,
            h.clock.now(),
          );
          await repo.buckets(
            'focus',
            dayBoundaries(['2026-12-05'], 'Africa/Casablanca'),
            a.context,
            h.clock.now(),
          );
        } finally {
          repo.aggregate = aggregate;
        }
        assert.deepEqual(captured[0].at(-1).$facet.items.slice(-2), [{ $skip: 5 }, { $limit: 5 }]);
        assert.ok(captured[0].at(-1).$facet.count.some((stage) => stage.$count === 'total'));
        assert.ok(captured[1].at(-1).$facet.days.some((stage) => stage.$bucket));
        assert.doesNotMatch(JSON.stringify(captured), /"\$(?:out|merge)"/);
        await assert.rejects(
          h.app
            .get(ActivityService)
            .events('2026-12-05', { ...new ActivityEventsQuery(), pageSize: 1000 }, a.context),
          { status: 400 },
        );
      },
    );
  },
);

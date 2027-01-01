const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('11.3 weekly milestones, mode history and week-calendar integration', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const get = (p, n) => h.get(p, n),
    prefs = get(
      'modules/research-preferences/business/services/research-preferences.service',
      'ResearchPreferencesService',
    ),
    game = get(
      'modules/gamification/business/services/gamification.service',
      'GamificationService',
    ),
    activity = get('modules/activity/business/services/activity.service', 'ActivityService'),
    init = get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
  const controls = h.connection.collection('personal_challenge_credits');
  const set = (d) => (h.clock.instant = Date.parse(d + 'T12:00Z'));
  async function actor(email) {
    h.clock.instant = Date.now();
    const a = await h.actor(email);
    set('2026-10-31');
    await init.chooseEmpty(a.context);
    return a;
  }
  async function policy(a, mode) {
    const p = await prefs.get(a.context);
    await prefs.save(
      {
        revision: p.revision,
        weeklyCapacityMinutes: 360,
        mode,
        restDays: mode === 'weekly' ? 3 : 0,
      },
      a.context,
    );
  }
  async function days(a, dates) {
    await h.connection.collection('daily_activity').insertMany(
      dates.map((date) => ({
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        userId: new Types.ObjectId(a.context.userId),
        date,
        taskCompletionCount: 1,
        events: [],
        firstActivityAt: new Date(date + 'T12:00Z'),
        lastActivityAt: new Date(date + 'T12:00Z'),
      })),
    );
  }
  const summary = (a) => game.summary(undefined, h.clock.now(), a.context);
  const {
    grantFreezes,
  } = require('../../dist-auth/modules/challenges/business/services/reward-accounting');
  const a = await actor('f11-integration@example.test');
  await policy(a, 'weekly');
  await days(a, [
    '2026-11-01',
    '2026-11-02',
    '2026-11-03',
    '2026-11-04',
    '2026-11-08',
    '2026-11-09',
    '2026-11-10',
    '2026-11-11',
  ]);
  await t.test(
    'qualified two-week threshold publishes once, with no XP and no repeat on concurrent reads',
    async () => {
      set('2026-11-15');
      assert.equal((await summary(a)).currentStreak, 2);
      await Promise.all([summary(a), summary(a)]);
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ recipient: a.context.userId, sourceKey: 'streak:weekly:2' }),
        1,
      );
      assert.equal(
        await h.connection
          .collection('xp_transactions')
          .countDocuments({ userId: new Types.ObjectId(a.context.userId) }),
        0,
      );
    },
  );
  await t.test(
    'protected week never increments or unlocks a milestone; mode resets retain once-account identity',
    async () => {
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        grantFreezes(
          h.connection,
          s,
          a.context,
          'test:weekly',
          'Synthetic Freeze',
          1,
          h.clock.now(),
          'test',
        ),
      );
      set('2026-11-22');
      assert.equal((await summary(a)).currentStreak, 2);
      assert.equal((await summary(a)).freezeBalance, 0);
      await policy(a, 'daily');
      set('2026-11-29');
      assert.equal((await summary(a)).streakMode, 'daily');
      await policy(a, 'weekly');
      await days(a, [
        '2026-12-06',
        '2026-12-07',
        '2026-12-08',
        '2026-12-09',
        '2026-12-13',
        '2026-12-14',
        '2026-12-15',
        '2026-12-16',
      ]);
      set('2026-12-20');
      assert.equal((await summary(a)).currentStreak, 2);
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ recipient: a.context.userId, sourceKey: 'streak:weekly:2' }),
        1,
      );
    },
  );
  await t.test(
    'history is scoped, mode-separated and DB paginated; prior units remain independent',
    async () => {
      const w = await activity.history(1, 1, a.context, 'weekly'),
        d = await activity.history(1, 5, a.context, 'daily');
      assert.equal(w.items.length, 1);
      assert.equal(w.items[0].unit, 'weeks');
      assert.equal(w.items[0].longestCount, 2);
      assert.equal(
        d.items.every((r) => r.unit === 'days'),
        true,
      );
      assert.equal(w.current.current, true);
      assert.equal(w.current.from, '2026-12-06');
      assert.equal((await activity.history(2, 1, a.context, 'weekly')).items.length, 0);
      await assert.rejects(async () => activity.history(1, 21, a.context), /pagination/);
    },
  );
  await t.test('all-week protection crosses month/year without inventing active days', async () => {
    const b = await actor('f11-calendar@example.test');
    set('2026-12-19');
    await policy(b, 'weekly');
    await days(b, ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
    set('2026-12-27');
    assert.equal((await summary(b)).currentStreak, 1);
    await h.writer.run(b.context, ['PLAN_UPDATE'], (s) =>
      grantFreezes(
        h.connection,
        s,
        b.context,
        'test:boundary',
        'Synthetic Freeze',
        1,
        h.clock.now(),
        'test',
      ),
    );
    set('2027-01-03');
    assert.equal((await summary(b)).currentStreak, 1);
    const range = await activity.daily('2026-12-30', '2027-01-03', b.context);
    for (const day of range.days.slice(0, 4)) {
      assert.equal(day.weeklyStreak.status, 'protected');
      assert.equal(day.streakEligible, false);
      assert.equal(day.streakProtectedWeek, true);
    }
    assert.equal(range.days[4].weeklyStreak.status, 'ongoing');
    assert.equal((await activity.history(1, 5, b.context, 'weekly')).pagination.total, 0);
    const r = await b.client.request('/activity/streak-history?page=1&pageSize=21');
    assert.equal(r.status, 400);
    assert.equal((await h.client().request('/activity/streak-history')).status, 401);
  });
  await t.test(
    'pre-existing weekly bests receive silent watermarks, never replayed celebrations',
    async () => {
      const c = await actor('f11-watermark@example.test');
      await controls.updateOne(
        { userId: c.context.userId, challengeId: 'streak', sourceId: 'state' },
        {
          $set: {
            policy: {
              id: 'policy:1:2026-10-25',
              effectiveFrom: '2026-10-25',
              mode: 'weekly',
              restDays: 3,
            },
            segmentId: 'policy:1:2026-10-25',
            cursor: '2026-10-24',
            current: 8,
            longest: 8,
          },
          $unset: { weeklyMilestonesInitialized: '' },
        },
      );
      set('2026-10-25');
      assert.equal((await summary(c)).currentStreak, 8);
      assert.equal(
        await controls.countDocuments({
          userId: c.context.userId,
          kind: 'streak-milestone',
          suppressed: true,
        }),
        3,
      );
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ recipient: c.context.userId, sourceKey: /streak:weekly:/ }),
        0,
      );
    },
  );
  await t.test(
    'all six weekly thresholds use distinct durable notices without functional rewards',
    async () => {
      const d = await actor('f11-thresholds@example.test');
      const {
        plusDays,
      } = require('../../dist-auth/modules/daily-activity/business/services/personal-streak');
      for (const [i, threshold] of [2, 4, 8, 12, 26, 52].entries()) {
        const start = plusDays('2026-11-01', i * 7);
        await controls.updateOne(
          { userId: d.context.userId, challengeId: 'streak', sourceId: 'state' },
          {
            $set: {
              policy: {
                id: 'policy:1:2026-11-01',
                effectiveFrom: '2026-11-01',
                mode: 'weekly',
                restDays: 3,
              },
              segmentId: 'policy:1:2026-11-01',
              cursor: plusDays(start, -1),
              current: threshold - 1,
              longest: threshold - 1,
              weeklyMilestonesInitialized: true,
            },
          },
        );
        await days(
          d,
          Array.from({ length: 4 }, (_, j) => plusDays(start, j)),
        );
        set(plusDays(start, 7));
        assert.equal((await summary(d)).currentStreak, threshold);
        await summary(d);
        assert.equal(
          await h.connection.collection('notifications').countDocuments({
            recipient: d.context.userId,
            sourceKey: 'streak:weekly:' + threshold,
          }),
          1,
        );
      }
      assert.equal(
        await controls.countDocuments({ userId: d.context.userId, kind: 'reward-grant' }),
        0,
      );
      assert.equal(
        await h.connection
          .collection('xp_transactions')
          .countDocuments({ userId: new Types.ObjectId(d.context.userId) }),
        0,
      );
    },
  );
  await t.test(
    'archived weekly bests are silently watermarked even when the active mode is daily',
    async () => {
      const e = await actor('f11-archived-watermark@example.test');
      await controls.insertOne({
        workspaceId: e.context.workspaceId,
        userId: e.context.userId,
        challengeId: 'streak:history',
        sourceId: 'policy:old:2026-10-04',
        kind: 'streak-segment',
        policy: { mode: 'weekly', restDays: 3 },
        longest: 12,
        current: 0,
        endedAt: '2026-10-24',
      });
      await controls.updateOne(
        { userId: e.context.userId, challengeId: 'streak', sourceId: 'state' },
        { $unset: { weeklyMilestonesInitialized: '' } },
      );
      await summary(e);
      assert.equal(
        await controls.countDocuments({
          userId: e.context.userId,
          kind: 'streak-milestone',
          suppressed: true,
        }),
        4,
      );
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ recipient: e.context.userId, sourceKey: /streak:weekly:/ }),
        0,
      );
    },
  );
});

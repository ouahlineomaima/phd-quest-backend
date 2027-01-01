const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('11.1/11.2 scheduled preferences and durable daily/weekly protection', async (t) => {
  const h = await coreHarness(false, undefined, {
    AUTH_RATE_REGISTER_IP: '1000',
    AUTH_RATE_LOGIN_IP: '1000',
  });
  t.after(() => h.close());
  const prefs = h.get(
      'modules/research-preferences/business/services/research-preferences.service',
      'ResearchPreferencesService',
    ),
    game = h.get(
      'modules/gamification/business/services/gamification.service',
      'GamificationService',
    ),
    init = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
  const {
      reconcileRewards,
    } = require('../../dist-auth/modules/challenges/business/services/challenge-rewards'),
    {
      grantFreezes,
      createCompetitionPenalty,
    } = require('../../dist-auth/modules/challenges/business/services/reward-accounting');
  const controls = h.connection.collection('personal_challenge_credits');
  let sequence = 0;
  const set = (d) => (h.clock.instant = Date.parse(d.includes('T') ? d : d + 'T12:00:00Z'));
  async function actor() {
    h.clock.instant = Date.now();
    const email = 'preferences-' + ++sequence + '@example.test';
    const a = await h.actor(email);
    a.email = email;
    set('2026-12-05');
    await init.chooseEmpty(a.context);
    return a;
  }
  async function active(a, days) {
    for (const date of days)
      await h.connection.collection('daily_activity').insertOne({
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        userId: new Types.ObjectId(a.context.userId),
        date,
        taskCompletionCount: 1,
        firstActivityAt: new Date(date + 'T12:00:00Z'),
        lastActivityAt: new Date(date + 'T12:00:00Z'),
        events: [],
      });
  }
  const view = (a) => prefs.get(a.context),
    summary = (a) => game.summary(undefined, h.clock.now(), a.context);
  async function schedule(a, mode, restDays) {
    const p = await view(a);
    await prefs.save(
      { revision: p.revision, weeklyCapacityMinutes: 480, mode, restDays },
      a.context,
    );
    return view(a);
  }
  await t.test('timezone Sunday boundary and bounded delayed reconciliation', async () => {
    const {
      localDay,
      nextSunday,
    } = require('../../dist-auth/modules/daily-activity/business/services/personal-streak');
    const {
      dayBoundaries,
    } = require('../../dist-auth/modules/activity/business/services/activity-calendar');
    const boundary = dayBoundaries(['2026-12-06'], 'Africa/Casablanca')[0];
    assert.equal(localDay(new Date(boundary.getTime() - 1), 'Africa/Casablanca'), '2026-12-05');
    assert.equal(localDay(boundary, 'Africa/Casablanca'), '2026-12-06');
    assert.equal(nextSunday('2026-12-06'), '2026-12-13');
    const a = await actor();
    await active(a, ['2020-01-01']);
    const p = await view(a);
    assert.equal(p.streak.reconciliationPending, true);
    assert.equal(
      await controls.countDocuments({ userId: a.context.userId, kind: 'streak-period' }),
      366,
    );
    await assert.rejects(
      () =>
        prefs.save(
          { revision: p.revision, weeklyCapacityMinutes: 360, mode: 'weekly', restDays: 3 },
          a.context,
        ),
      /updating/,
    );
    assert.equal(
      await controls.countDocuments({ userId: a.context.userId, kind: 'streak-period' }),
      366,
      'rejected write rolls back its additional batch',
    );
  });
  await t.test(
    'defaults, immediate capacity, scheduling/edit/cancel, stale writes and isolation',
    async () => {
      const a = await actor(),
        b = await actor();
      let p = await view(a);
      assert.equal(p.current.mode, 'daily');
      assert.equal(p.current.restDays, 0);
      assert.equal(p.weeklyCapacityMinutes, 360);
      p = await schedule(a, 'weekly', 3);
      assert.equal(p.current.mode, 'daily');
      assert.equal(p.upcoming.effectiveFrom, '2026-12-06');
      assert.equal(p.weeklyCapacityMinutes, 480);
      const planning = h.get(
        'modules/weekly-plans/business/services/weekly-planning.service',
        'WeeklyPlanningService',
      );
      assert.equal((await planning.context('2026-12-06', a.context)).defaultCapacityMinutes, 480);
      await assert.rejects(
        async () =>
          prefs.save(
            { revision: p.revision, weeklyCapacityMinutes: 480, mode: 'weekly', restDays: 4 },
            a.context,
          ),
        /Check/,
      );
      await prefs.cancel(p.revision, a.context);
      assert.equal((await view(a)).upcoming, null);
      await assert.rejects(() => prefs.cancel(p.revision, a.context), /changed/);
      p = await schedule(a, 'daily', 2);
      assert.equal(p.upcoming.restDays, 2);
      p = await schedule(a, 'daily', 1);
      assert.equal(p.upcoming.restDays, 1);
      assert.equal((await view(b)).weeklyCapacityMinutes, 360);
      set('2026-12-06');
      p = await view(a);
      assert.equal(p.current.restDays, 1);
      assert.equal(p.upcoming, null);
      assert.equal(
        await controls.countDocuments({ userId: a.context.userId, kind: 'reward-grant' }),
        0,
      );
    },
  );
  await t.test(
    'old policy settles first; daily rest first, freeze fallback, exhaustion and Sunday reset',
    async () => {
      const a = await actor();
      await active(a, ['2026-12-05']);
      await schedule(a, 'daily', 1);
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        grantFreezes(
          h.connection,
          s,
          a.context,
          'test:daily',
          'Synthetic grant',
          1,
          h.clock.now(),
          'test',
        ),
      );
      set('2026-12-07');
      let g = await summary(a);
      assert.equal(g.currentStreak, 1);
      assert.equal(g.remainingRestDays, 0);
      assert.equal(g.freezeBalance, 1);
      set('2026-12-08');
      g = await summary(a);
      assert.equal(g.currentStreak, 1);
      assert.equal(g.freezeBalance, 0);
      set('2026-12-09');
      assert.equal((await summary(a)).currentStreak, 0);
      await active(a, ['2026-12-12']);
      set('2026-12-13');
      g = await summary(a);
      assert.equal(g.currentStreak, 1);
      assert.equal(g.remainingRestDays, 1);
      set('2026-12-14');
      g = await summary(a);
      assert.equal(g.currentStreak, 1);
      assert.equal(g.remainingRestDays, 0);
      const b = await actor();
      await active(b, ['2026-12-04']);
      await schedule(b, 'daily', 3);
      set('2026-12-06');
      assert.equal((await summary(b)).currentStreak, 0, 'Saturday cannot use Sunday policy');
    },
  );
  for (const rest of [0, 1, 2, 3])
    await t.test('weekly threshold ' + (7 - rest) + ' and no premature count', async () => {
      const a = await actor();
      await active(a, ['2026-12-05']);
      await schedule(a, 'weekly', rest);
      await active(
        a,
        Array.from({ length: 7 - rest }, (_, i) => '2026-12-' + String(6 + i).padStart(2, '0')),
      );
      set('2026-12-12');
      assert.equal((await summary(a)).currentStreak, 0);
      set('2026-12-13');
      let g = await summary(a);
      assert.equal(g.streakMode, 'weekly');
      assert.equal(g.currentStreak, 1);
      assert.equal(g.currentWeek.requiredDays, 7 - rest);
      assert.ok(
        await controls.findOne({
          userId: a.context.userId,
          kind: 'streak-segment',
          sourceId: 'legacy',
        }),
      );
      if (rest === 3) {
        await schedule(a, 'weekly', 1);
        set('2026-12-20');
        g = await summary(a);
        assert.equal(g.currentStreak, 0, 'unfinished previous week resets before new allowance');
        assert.equal(g.currentWeek.requiredDays, 6);
      }
    });
  await t.test(
    'weekly freeze once, concurrent reads, no daily charges and future grant cannot repair',
    async () => {
      const a = await actor();
      await schedule(a, 'weekly', 3);
      await active(a, ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
      set('2026-12-13');
      assert.equal((await summary(a)).currentStreak, 1);
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        grantFreezes(
          h.connection,
          s,
          a.context,
          'test:weekly',
          'Synthetic weekly grant',
          1,
          h.clock.now(),
          'test',
        ),
      );
      set('2026-12-20');
      await Promise.all([summary(a), summary(a)]);
      let g = await summary(a);
      assert.equal(g.currentStreak, 1);
      assert.equal(g.freezeBalance, 0);
      assert.equal(
        await controls.countDocuments({
          userId: a.context.userId,
          kind: 'freeze-consumption',
          challengeId: 'streak:weekly',
        }),
        1,
      );
      assert.equal(
        await controls.countDocuments({
          userId: a.context.userId,
          kind: 'freeze-consumption',
          challengeId: 'streak:daily',
        }),
        0,
      );
      set('2026-12-27');
      assert.equal((await summary(a)).currentStreak, 0);
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        grantFreezes(
          h.connection,
          s,
          a.context,
          'test:late',
          'Late grant',
          1,
          h.clock.now(),
          'test',
        ),
      );
      assert.equal((await summary(a)).currentStreak, 0);
      assert.equal((await summary(a)).freezeBalance, 1);
    },
  );
  await t.test(
    'allowance preserves a qualified weekly run; mode switches retain history and restart state',
    async () => {
      const a = await actor();
      await schedule(a, 'weekly', 3);
      await active(a, ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
      set('2026-12-13');
      assert.equal((await summary(a)).currentStreak, 1);
      await schedule(a, 'weekly', 1);
      await active(a, ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
      set('2026-12-20');
      assert.equal((await summary(a)).currentStreak, 2);
      await schedule(a, 'daily', 0);
      await active(a, [
        '2026-12-20',
        '2026-12-21',
        '2026-12-22',
        '2026-12-23',
        '2026-12-24',
        '2026-12-25',
      ]);
      set('2026-12-27');
      let p = await view(a);
      assert.equal(p.current.mode, 'daily');
      assert.equal(p.streak.currentStreak, 0);
      assert.ok(
        await controls.findOne({ userId: a.context.userId, kind: 'streak-segment', current: 3 }),
      );
      const { createAuthApplication } = require('../../dist-auth/auth/auth-application'),
        app = await createAuthApplication(h.env, h.clock, false);
      try {
        assert.equal(
          (await app.get(game.constructor).summary(undefined, h.clock.now(), a.context)).streakMode,
          'daily',
        );
      } finally {
        await app.close();
      }
    },
  );
  await t.test(
    'restore retains preferences, rest receipts, spent freezes and penalty accounting',
    async () => {
      const a = await actor(),
        backup = h.get('modules/backup/business/services/backup.service', 'BackupService'),
        empty = await backup.export(a.context);
      await active(a, ['2026-12-05']);
      await schedule(a, 'daily', 1);
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        grantFreezes(
          h.connection,
          s,
          a.context,
          'test:backup',
          'Backup grant',
          2,
          h.clock.now(),
          'test',
        ),
      );
      set('2026-12-08');
      await summary(a);
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        createCompetitionPenalty(
          h.connection,
          s,
          a.context,
          'synthetic:debt',
          'Penalty',
          h.clock.now(),
        ),
      );
      const before = await view(a),
        count = await controls.countDocuments({
          userId: a.context.userId,
          kind: 'rest-consumption',
        }),
        balance = (await summary(a)).freezeBalance;
      const p = await backup.preview(empty, a.context);
      await backup.restore(
        { backup: empty, revision: p.revision, digest: p.digest, confirmation: 'REPLACE ALL DATA' },
        a.context,
      );
      assert.equal((await view(a)).current.restDays, before.current.restDays);
      assert.equal(
        await controls.countDocuments({ userId: a.context.userId, kind: 'rest-consumption' }),
        count,
      );
      assert.equal((await summary(a)).freezeBalance, balance);
      await h.connection.transaction((s) =>
        reconcileRewards(h.connection, s, a.context, h.clock.now(), 'America/New_York'),
      );
      assert.equal(
        await controls.countDocuments({ userId: a.context.userId, kind: 'rest-consumption' }),
        count,
      );
    },
  );
});

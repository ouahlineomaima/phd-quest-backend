const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
test('Phase 10.2 durable rewards and automatic streak protection', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const at = Date.parse('2026-12-15T12:00:00Z');
  h.clock.instant = at;
  const a = await h.actor('rewards-a@example.test'),
    b = await h.actor('rewards-b@example.test');
  const init = h.get(
    'modules/research-initialization/business/services/research-initialization.service',
    'ResearchInitializationService',
  );
  await init.chooseEmpty(a.context);
  await init.chooseEmpty(b.context);
  const svc = h.get('modules/challenges/business/services/challenges.service', 'ChallengesService'),
    game = h.get(
      'modules/gamification/business/services/gamification.service',
      'GamificationService',
    );
  const {
    issueChallengeReward,
    reconcileRewards,
  } = require('../../dist-auth/modules/challenges/business/services/challenge-rewards');
  const { streaks } = require('../../dist-auth/modules/daily-activity/business/services/streaks');
  const controls = h.connection.collection('personal_challenge_credits'),
    records = h.connection.collection('personal_challenges');
  const own = (actor) => ({ workspaceId: actor.context.workspaceId, userId: actor.context.userId });
  const activity = async (actor, dates) => {
    await h.connection.collection('daily_activity').insertMany(
      dates.map((date) => ({
        workspaceId: new Types.ObjectId(actor.context.workspaceId),
        userId: new Types.ObjectId(actor.context.userId),
        date,
        taskCompletionCount: 1,
        firstActivityAt: new Date(date + 'T12:00:00Z'),
        lastActivityAt: new Date(date + 'T12:00:00Z'),
        events: [],
      })),
    );
    await h.connection.collection('xp_transactions').insertMany(
      dates.map((date) => ({
        workspaceId: new Types.ObjectId(actor.context.workspaceId),
        userId: new Types.ObjectId(actor.context.userId),
        sourceType: 'task_completion',
        sourceId: date + ':' + randomUUID(),
        amount: 1,
        awardedAt: new Date(date + 'T12:00:00Z'),
        description: 'Synthetic task',
        metadata: {},
      })),
    );
  };
  const input = (metric, target, title) => ({
    requestId: randomUUID(),
    title,
    metric,
    target,
    startDate: '2026-12-01',
    deadline: '2026-12-31',
  });
  async function receipt(actor, metric, target, title) {
    const view = await svc.create(input(metric, target, title), actor.context),
      row = await records.findOne({ _id: view.id });
    const completionEvidence = {
      policyVersion: row.policyVersion,
      target,
      progress: target,
      evidenceCount: target,
      evidenceDigest: 'synthetic-proof',
      prospectiveFreezes: row.prospectiveFreezes,
      distribution: 'deferred',
    };
    await records.updateOne(
      { _id: row._id },
      {
        $set: {
          status: 'completed',
          completedAt: new Date(at),
          progress: target,
          completionEvidence,
        },
      },
    );
    await controls.updateOne(
      { ...own(actor), challengeId: row._id, kind: 'reservation' },
      { $set: { completionEvidence, completedAt: new Date(at) } },
    );
    return records.findOne({ _id: row._id });
  }
  let gold, researchBackup;
  async function login(actor, email) {
    actor.client = h.client();
    await actor.client.flow();
    assert.equal(
      (await actor.client.request('/auth/login', { email, password: PASSWORD })).status,
      200,
    );
    const token = [...actor.client.jar].find(([name]) => name.includes('session'))[1];
    const sessions = h.get('modules/auth/business/services/session.service', 'SessionService');
    const { identity } = await sessions.resolve(token, false);
    actor.context = await h
      .get('modules/workspaces/business/services/workspaces.service', 'WorkspacesService')
      .resolve(identity);
  }
  await t.test(
    'Bronze/Silver/Gold, Personal/manual/restored exclusion and concurrent deferred issuance',
    async () => {
      await receipt(a, 'tasks', 20, 'Bronze reward');
      await receipt(a, 'focus', 25, 'Silver reward');
      gold = await receipt(a, 'xp', 1000, 'Gold reward');
      const personal = await receipt(a, 'goals', 1, 'Personal receipt');
      assert.equal(
        await h.connection.transaction((s) =>
          issueChallengeReward(h.connection, s, a.context, personal, new Date(at)),
        ),
        0,
      );
      const restored = { ...gold, _id: new Types.ObjectId().toHexString(), restored: true };
      assert.equal(
        await h.connection.transaction((s) =>
          issueChallengeReward(h.connection, s, a.context, restored, new Date(at)),
        ),
        0,
      );
      await Promise.all([
        svc.reconcile(a.context),
        svc.reconcile(a.context),
        svc.reconcile(a.context),
      ]);
      assert.equal((await svc.rewards({ page: 1, pageSize: 5 }, a.context)).balance, 6);
      assert.equal(await controls.countDocuments({ ...own(a), kind: 'reward-grant' }), 3);
      assert.ok(
        (await controls.find({ ...own(a), kind: 'reward-grant' }).toArray()).every(
          (r) => r.at.getTime() === at,
        ),
      );
      assert.equal((await svc.rewards({ page: 1, pageSize: 5 }, b.context)).balance, 0);
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ sourceKey: /^challenge-completed:/ }),
        0,
        'historical issuance stays silent',
      );
      researchBackup = await h
        .get('modules/backup/business/services/backup.service', 'BackupService')
        .export(a.context);
    },
  );
  await t.test(
    'consecutive missed days, concurrency, counts not increasing and no ongoing/active-day spending',
    async () => {
      await activity(a, ['2026-12-14', '2026-12-15']);
      h.clock.instant = Date.parse('2026-12-18T12:00:00Z');
      const summaries = await Promise.all([
        game.summary(undefined, h.clock.now(), a.context),
        game.summary(undefined, h.clock.now(), a.context),
      ]);
      assert.ok(summaries.every((s) => s.currentStreak === 2 && s.freezeBalance === 4));
      assert.equal(await controls.countDocuments({ ...own(a), kind: 'freeze-consumption' }), 2);
      assert.equal(
        await controls.countDocuments({
          ...own(a),
          kind: 'freeze-consumption',
          date: '2026-12-18',
        }),
        0,
      );
      await activity(a, ['2026-12-18']);
      const resumed = await game.summary(undefined, h.clock.now(), a.context);
      assert.equal(resumed.currentStreak, 3);
      assert.equal(resumed.freezeBalance, 4);
      const notices = await h.connection
        .collection('notifications')
        .find({ recipient: a.context.userId, type: 'streak-protected' })
        .toArray();
      assert.equal(notices.length, 1);
      assert.deepEqual(
        streaks(['2026-12-14', '2026-12-15', '2026-12-18'], '2026-12-18', [
          '2026-12-16',
          '2026-12-17',
        ]),
        { currentStreak: 3, longestStreak: 3 },
      );
    },
  );
  await t.test(
    'activity remains real; protected days never credit challenges; pagination and durable restarts',
    async () => {
      const service = h.get(
        'modules/activity/business/services/activity.service',
        'ActivityService',
      );
      const range = await service.daily('2026-12-14', '2026-12-18', a.context);
      const protectedDay = range.days.find((d) => d.date === '2026-12-16');
      assert.equal(protectedDay.streakProtected, true);
      assert.equal(protectedDay.streakEligible, false);
      assert.equal(protectedDay.metrics.tasksCompleted, 0);
      assert.equal(range.consistency.activeDays, 3);
      assert.equal(range.streak.currentStreak, 3);
      const challenge = await svc.create(input('days', 14, 'Actual days only'), a.context);
      const raw = await records.findOne({ _id: challenge.id });
      assert.equal(raw.progress, 2);
      const history = await svc.rewards({ page: 1, pageSize: 5 }, a.context);
      assert.equal(history.pagination.total, 5);
      assert.equal(history.items.length, 5);
      assert.ok(!('workspaceId' in history.items[0]));
      const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
      const app = await createAuthApplication(h.env, h.clock, false);
      try {
        const next = app.get(game.constructor);
        assert.equal((await next.summary(undefined, h.clock.now(), a.context)).freezeBalance, 4);
      } finally {
        await app.close();
      }
    },
  );
  await t.test(
    'exhaustion breaks streak; later-earned inventory cannot repair earlier missed dates',
    async () => {
      h.clock.instant = Date.parse('2026-12-25T12:00:00Z');
      await login(a, 'rewards-a@example.test');
      await login(b, 'rewards-b@example.test');
      const exhausted = await game.summary(undefined, h.clock.now(), a.context);
      assert.equal(exhausted.freezeBalance, 0);
      assert.equal(exhausted.currentStreak, 0);
      assert.equal(await controls.countDocuments({ ...own(a), kind: 'freeze-consumption' }), 6);
      const bReceipt = await receipt(b, 'xp', 200, 'Later bronze');
      await activity(b, ['2026-12-20']);
      await svc.reconcile(b.context);
      assert.equal((await game.summary(undefined, h.clock.now(), b.context)).freezeBalance, 1);
      assert.equal(await controls.countDocuments({ ...own(b), kind: 'freeze-consumption' }), 0);
      assert.equal(
        (await controls.findOne({ ...own(b), kind: 'reward-grant' })).at.getTime(),
        h.clock.instant,
      );
      assert.equal(bReceipt.completedAt.getTime(), at);
    },
  );
  await t.test(
    'research backup restoration preserves spent inventory, grants/reservations and protected dates',
    async () => {
      const backup = h.get('modules/backup/business/services/backup.service', 'BackupService'),
        file = researchBackup,
        preview = await backup.preview(file, a.context);
      await backup.restore(
        {
          backup: file,
          revision: preview.revision,
          digest: preview.digest,
          confirmation: 'REPLACE ALL DATA',
        },
        a.context,
      );
      await svc.reconcile(a.context);
      assert.equal((await svc.rewards({ page: 1, pageSize: 5 }, a.context)).balance, 0);
      assert.equal(await controls.countDocuments({ ...own(a), kind: 'reward-grant' }), 3);
      assert.equal(await controls.countDocuments({ ...own(a), kind: 'freeze-consumption' }), 6);
      assert.ok(
        (await records.find({ ...own(a) }).toArray()).every(
          (r) => r.restored && r.prospectiveFreezes === 0,
        ),
      );
    },
  );
  await t.test(
    'timezone midnight and strict availability boundaries; rollback keeps inventory intact',
    async () => {
      const simulated = h.clock.instant;
      h.clock.instant = Date.now();
      const c = await h.actor('rewards-c@example.test');
      h.clock.instant = simulated;
      await init.chooseEmpty(c.context);
      const row = await receipt(c, 'xp', 200, 'Boundary bronze');
      const issueAt = new Date('2026-12-16T05:00:00Z');
      await h.connection.transaction((s) =>
        issueChallengeReward(h.connection, s, c.context, row, issueAt),
      );
      await activity(c, ['2026-12-14']);
      await h.connection.transaction((s) =>
        reconcileRewards(
          h.connection,
          s,
          c.context,
          new Date('2026-12-16T12:00:00Z'),
          'America/New_York',
        ),
      );
      assert.equal(
        await controls.countDocuments({ ...own(c), kind: 'freeze-consumption' }),
        0,
        'grant at midnight cannot repair the previous day',
      );
      await activity(c, ['2026-12-16']);
      await h.connection.transaction((s) =>
        reconcileRewards(
          h.connection,
          s,
          c.context,
          new Date('2026-12-18T04:59:59Z'),
          'America/New_York',
        ),
      );
      assert.equal(
        await controls.countDocuments({ ...own(c), kind: 'freeze-consumption' }),
        0,
        'local ongoing day is not spent',
      );
      await assert.rejects(
        () =>
          h.connection.transaction(async (s) => {
            await reconcileRewards(
              h.connection,
              s,
              c.context,
              new Date('2026-12-18T05:00:00Z'),
              'America/New_York',
            );
            throw Error('synthetic abort');
          }),
        /synthetic abort/,
      );
      assert.equal(await controls.countDocuments({ ...own(c), kind: 'freeze-consumption' }), 0);
      await h.connection.transaction((s) =>
        reconcileRewards(
          h.connection,
          s,
          c.context,
          new Date('2026-12-18T05:00:00Z'),
          'America/New_York',
        ),
      );
      assert.equal(
        (await controls.findOne({ ...own(c), kind: 'freeze-consumption' })).date,
        '2026-12-17',
      );
    },
  );
  await t.test(
    'live automatic completion grants and announces the earned reward in the existing celebration',
    async () => {
      const d = await h.actor('rewards-live@example.test');
      await init.chooseEmpty(d.context);
      const row = await svc.create(input('xp', 200, 'Live reward'), d.context);
      await h.writer.run(d.context, ['PLAN_UPDATE'], (session) =>
        h.connection.collection('xp_transactions').insertOne(
          {
            workspaceId: new Types.ObjectId(d.context.workspaceId),
            userId: new Types.ObjectId(d.context.userId),
            sourceType: 'synthetic',
            sourceId: randomUUID(),
            amount: 200,
            awardedAt: h.clock.now(),
          },
          { session },
        ),
      );
      assert.equal(
        (await records.findOne({ _id: row.id })).completionEvidence.distribution,
        'issued',
      );
      assert.equal((await svc.rewards({ page: 1, pageSize: 5 }, d.context)).balance, 1);
      const notice = await h.connection
        .collection('notifications')
        .findOne({ sourceKey: 'challenge-completed:' + row.id });
      assert.match(notice.description, /earned 1 Streak Freeze/);
      await svc.reconcile(d.context);
      assert.equal(await controls.countDocuments({ ...own(d), kind: 'reward-grant' }), 1);
    },
  );
});

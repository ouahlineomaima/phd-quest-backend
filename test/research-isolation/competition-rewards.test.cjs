const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('10.3 competition settlement, penalties and XP integrity', async (t) => {
  const h = await coreHarness(false, undefined, {
    AUTH_RATE_REGISTER_IP: '1000',
    AUTH_RATE_LOGIN_IP: '1000',
  });
  t.after(() => h.close());
  const base = Date.parse('2026-12-20T12:00:00Z');
  h.clock.instant = base;
  const competitions = h.get(
      'modules/competitions/business/services/competitions.service',
      'CompetitionsService',
    ),
    init = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    ),
    game = h.get(
      'modules/gamification/business/services/gamification.service',
      'GamificationService',
    );
  const {
    socialKey,
  } = require('../../dist-auth/modules/social/persistence/repositories/social.repository');
  const {
    socialEvidence,
  } = require('../../dist-auth/modules/social/business/services/social-evidence');
  const {
    grantFreezes,
    createCompetitionPenalty,
  } = require('../../dist-auth/modules/challenges/business/services/reward-accounting');
  const controls = h.connection.collection('personal_challenge_credits'),
    members = h.connection.collection('competition_members');
  let seq = 0;
  const owner = (a) => ({ workspaceId: a.context.workspaceId, userId: a.context.userId });
  const actor = async () => {
    const a = await h.actor('reward-' + ++seq + '@example.test');
    await init.chooseEmpty(a.context);
    return a;
  };
  const earn = async (a, amount) =>
    h.writer.run(a.context, ['PLAN_UPDATE'], (session) =>
      h.connection.collection('xp_transactions').insertOne(
        {
          workspaceId: new Types.ObjectId(a.context.workspaceId),
          userId: new Types.ObjectId(a.context.userId),
          sourceType: 'task_completion',
          sourceId: 'synthetic:' + randomUUID(),
          amount,
          awardedAt: h.clock.now(),
          description: 'Synthetic earned XP',
          metadata: {},
        },
        { session },
      ),
    );
  const finance = async (a, fn) =>
    h.writer.run(a.context, ['PLAN_UPDATE'], (session) => fn(session));
  const ledger = (a) => controls.findOne({ ...owner(a), kind: 'reward-account' });
  async function fixture(mode = 'classic', scores = [400, 300, 200, 0]) {
    h.clock.instant = base;
    const users = [];
    for (const score of scores) {
      void score;
      users.push(await actor());
    }
    const input = {
      title: 'Reward competition',
      type: 'challenge',
      metric: 'xp',
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      timezone: users[0].context.identity.user.timezone,
      mode,
      rewards: [3, 2, 1],
      lastPlacePenalty: mode === 'high-stakes',
      acceptHighStakes: mode === 'high-stakes',
    };
    const c = await competitions.create(users[0].context.identity, input);
    for (const a of users.slice(1)) {
      const ids = [users[0].context.userId, a.context.userId].sort();
      await h.connection.collection('friendships').insertOne({
        _id: socialKey(...ids),
        users: ids,
        status: 'accepted',
        requester: ids[0],
        recipient: ids[1],
        version: 1,
        createdAt: h.clock.now(),
        updatedAt: h.clock.now(),
        acceptedAt: h.clock.now(),
        cooldownUntil: null,
      });
      await competitions.invite(users[0].context.identity, c.id, a.context.userId, c.version);
      if (mode === 'high-stakes')
        await assert.rejects(
          () => competitions.respond(a.context.identity, c.id, 'accept', c.version),
          /High Stakes/,
        );
      await competitions.respond(
        a.context.identity,
        c.id,
        'accept',
        c.version,
        mode === 'high-stakes',
      );
    }
    h.clock.instant = Date.parse('2026-12-21T12:00:00Z');
    for (let i = 0; i < users.length; i++)
      if (scores[i])
        await h.writer.run(users[i].context, ['PLAN_UPDATE'], async (session) => {
          await h.connection.collection('xp_transactions').insertOne(
            {
              workspaceId: new Types.ObjectId(users[i].context.workspaceId),
              userId: new Types.ObjectId(users[i].context.userId),
              sourceType: 'task_completion',
              sourceId: 'score:' + randomUUID(),
              amount: scores[i],
              awardedAt: h.clock.now(),
            },
            { session },
          );
          await socialEvidence(
            h.connection,
            session,
            owner(users[i]),
            'xp',
            randomUUID(),
            h.clock.now(),
            scores[i],
          );
        });
    return { users, c, input };
  }
  const finish = async (id) => {
    h.clock.instant = Date.parse('2026-12-22T12:00:00Z');
    await competitions.process(id);
  };
  await t.test(
    'Classic allocations, participation lock, thresholds, ties and no legacy obligations',
    async () => {
      const { users, c, input } = await fixture('classic', [400, 300, 0]);
      h.clock.instant = base;
      await assert.rejects(
        () =>
          competitions.edit(users[0].context.identity, c.id, {
            ...input,
            metric: 'tasks',
            version: 1,
          }),
        /locked/,
      );
      await finish(c.id);
      assert.equal((await ledger(users[0])).balance, 3);
      assert.equal((await ledger(users[1])).balance, 2);
      assert.equal(await ledger(users[2]), null);
      await Promise.all([competitions.process(c.id), competitions.process(c.id)]);
      assert.equal(
        await controls.countDocuments({ kind: 'reward-grant', challengeId: 'competition:' + c.id }),
        2,
      );
      const tie = await fixture('classic', [300, 300, 200]);
      await finish(tie.c.id);
      assert.deepEqual(
        await Promise.all(tie.users.map(async (a) => (await ledger(a)).balance)),
        [2, 2, 1],
      );
      const all = await fixture('high-stakes', [300, 300, 300, 300]);
      await finish(all.c.id);
      assert.equal(await controls.countDocuments({ challengeId: 'competition:' + all.c.id }), 0);
      const legacy = await fixture('classic', [400, 300]);
      await h.connection
        .collection('competitions')
        .updateOne({ _id: legacy.c.id }, { $unset: { mode: '', rewardPolicy: '' } });
      await finish(legacy.c.id);
      assert.equal(await controls.countDocuments({ challengeId: 'competition:' + legacy.c.id }), 0);
    },
  );
  await t.test(
    'High Stakes consent, retained withdrawal, zero-activity last place and XP fallback',
    async () => {
      const { c } = await fixture(); // Classic has no penalty regardless of last place.
      await finish(c.id);
      assert.equal(
        await controls.countDocuments({ challengeId: 'competition:' + c.id, kind: 'penalty' }),
        0,
      );
      const hs = await fixture('high-stakes');
      await earn(hs.users[3], 40);
      await competitions.withdraw(hs.users[3].context.identity, hs.c.id);
      await finish(hs.c.id);
      const loser = hs.users[3],
        p = await controls.findOne({ ...owner(loser), kind: 'penalty' });
      assert.equal(p.paidXp, 40);
      assert.equal(p.remainingXp, 60);
      assert.equal(p.paidFreeze, 0);
      const summary = await game.summary(undefined, h.clock.now(), loser.context);
      assert.equal(summary.totalXp, 0);
      assert.equal(summary.earnedXp, 40);
      await finance(loser, (s) =>
        grantFreezes(
          h.connection,
          s,
          owner(loser),
          'new:reward',
          'Future reward',
          1,
          h.clock.now(),
          'test',
        ),
      );
      assert.equal(
        (await ledger(loser)).balance,
        1,
        'partial XP obligation must never take a full freeze',
      );
      await earn(loser, 60);
      assert.equal((await controls.findOne({ ...owner(loser), kind: 'penalty' })).remainingXp, 0);
      assert.equal((await ledger(loser)).xpDeducted, 100);
      assert.equal((await ledger(loser)).balance, 1);
      const after = await game.summary(undefined, h.clock.now(), loser.context);
      assert.equal(after.totalXp, 0);
      assert.equal(after.earnedXp, 100);
      assert.ok(after.playerLevel >= 2);
      assert.equal(
        await h.connection
          .collection('xp_transactions')
          .countDocuments({ userId: new Types.ObjectId(loser.context.userId) }),
        2,
      );
      const detail = await competitions.detail(loser.context.identity, hs.c.id);
      assert.equal(detail.currentUser.rewardResult.pendingXp, 0);
    },
  );
  await t.test(
    'tied last place, insufficient High Stakes participation and cancellation void financial obligations',
    async () => {
      const tied = await fixture('high-stakes', [400, 300, 0, 0]);
      await finish(tied.c.id);
      assert.equal(
        await controls.countDocuments({ kind: 'penalty', challengeId: 'competition:' + tied.c.id }),
        0,
      );
      const tooFew = await fixture('high-stakes', [400, 300, 0]);
      await finish(tooFew.c.id);
      assert.equal(await controls.countDocuments({ challengeId: 'competition:' + tooFew.c.id }), 0);
      h.clock.instant = base;
      const cancelled = await actor();
      const c = await competitions.create(cancelled.context.identity, {
        title: 'Cancel risk',
        type: 'challenge',
        metric: 'xp',
        startDate: '2026-12-21',
        endDate: '2026-12-21',
        timezone: cancelled.context.identity.user.timezone,
        mode: 'high-stakes',
        acceptHighStakes: true,
      });
      await competitions.cancel(cancelled.context.identity, c.id, c.version);
      assert.equal(await controls.countDocuments({ challengeId: 'competition:' + c.id }), 0);
    },
  );
  await t.test(
    'freeze priority, oldest-first deferred obligations, concurrent future earnings and no double charge',
    async () => {
      h.clock.instant = base;
      const a = await actor();
      await finance(a, async (s) => {
        await grantFreezes(h.connection, s, owner(a), 'seed', 'Seed', 1, h.clock.now(), 'test');
        await createCompetitionPenalty(
          h.connection,
          s,
          owner(a),
          'freeze-cost',
          'Freeze penalty',
          h.clock.now(),
        );
      });
      assert.equal((await ledger(a)).balance, 0);
      assert.equal((await controls.findOne({ ...owner(a), kind: 'penalty' })).paidFreeze, 1);
      const b = await actor();
      await finance(b, (s) =>
        createCompetitionPenalty(h.connection, s, owner(b), 'old', 'Old penalty', h.clock.now()),
      );
      h.clock.instant++;
      await finance(b, (s) =>
        createCompetitionPenalty(h.connection, s, owner(b), 'next', 'Next penalty', h.clock.now()),
      );
      await finance(b, (s) =>
        grantFreezes(h.connection, s, owner(b), 'earned', 'New freeze', 1, h.clock.now(), 'test'),
      );
      assert.equal(
        (await controls.findOne({ ...owner(b), kind: 'penalty', challengeId: 'competition:old' }))
          .remainingXp,
        0,
      );
      assert.equal(
        (await controls.findOne({ ...owner(b), kind: 'penalty', challengeId: 'competition:next' }))
          .remainingXp,
        100,
      );
      await Promise.all([earn(b, 40), earn(b, 60)]);
      const q = await controls.findOne({
        ...owner(b),
        kind: 'penalty',
        challengeId: 'competition:next',
      });
      assert.equal(q.remainingXp, 0);
      assert.equal(q.paidXp, 100);
      assert.equal((await ledger(b)).xpDeducted, 100);
      assert.equal((await ledger(b)).balance, 0);
      await finance(b, (s) =>
        createCompetitionPenalty(h.connection, s, owner(b), 'next', 'Next penalty', h.clock.now()),
      );
      assert.equal((await ledger(b)).xpDeducted, 100);
    },
  );
  await t.test(
    'research restore, restart, account isolation and retained attained progression',
    async () => {
      h.clock.instant = base;
      const a = await actor(),
        b = await actor();
      const backups = h.get('modules/backup/business/services/backup.service', 'BackupService');
      const exportClock = h.clock.instant;
      h.clock.instant = Date.now();
      const file = await backups.export(a.context);
      h.clock.instant = exportClock;
      await earn(a, 150);
      await finance(a, (s) =>
        createCompetitionPenalty(h.connection, s, owner(a), 'debit', 'Debit', h.clock.now()),
      );
      let g = await game.summary(undefined, h.clock.now(), a.context);
      assert.equal(g.totalXp, 50);
      assert.equal(g.earnedXp, 150);
      const level = g.playerLevel;
      const preview = await backups.preview(file, a.context);
      await backups.restore(
        {
          backup: file,
          revision: preview.revision,
          digest: preview.digest,
          confirmation: 'REPLACE ALL DATA',
        },
        a.context,
      );
      g = await game.summary(undefined, h.clock.now(), a.context);
      assert.equal(g.totalXp, 0);
      assert.equal(g.xpDeductions, 100);
      assert.equal(g.playerLevel, level);
      assert.equal((await game.summary(undefined, h.clock.now(), b.context)).xpDeductions, 0);
      const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
      const app = await createAuthApplication(h.env, h.clock, false);
      try {
        const service = app.get(game.constructor);
        assert.equal(
          (await service.summary(undefined, h.clock.now(), a.context)).xpDeductions,
          100,
        );
      } finally {
        await app.close();
      }
    },
  );
  await t.test(
    'Weekly-plan-style response includes reward granted by final transaction hooks',
    async () => {
      h.clock.instant = base;
      const a = await actor();
      const challenges = h.get(
        'modules/challenges/business/services/challenges.service',
        'ChallengesService',
      );
      await challenges.create(
        {
          requestId: randomUUID(),
          title: 'Immediate XP reward',
          metric: 'xp',
          target: 200,
          startDate: '2026-12-20',
          deadline: '2026-12-30',
        },
        a.context,
      );
      const response = await h.writer.run(a.context, ['TASK_COMPLETE'], async (session) => {
        await h.connection.collection('xp_transactions').insertOne(
          {
            workspaceId: new Types.ObjectId(a.context.workspaceId),
            userId: new Types.ObjectId(a.context.userId),
            sourceType: 'task_completion',
            sourceId: 'snapshot:' + randomUUID(),
            amount: 200,
            awardedAt: h.clock.now(),
            description: 'Synthetic snapshot',
            metadata: {},
          },
          { session },
        );
        return { gamification: await game.summary(session, h.clock.now(), a.context) };
      });
      assert.equal(response.gamification.freezeBalance, 1);
      assert.equal((await ledger(a)).balance, 1);
    },
  );
  await t.test(
    'concurrent protection, grant and penalty serialize on the same account',
    async () => {
      h.clock.instant = base - 2 * 86400000;
      const a = await actor();
      await finance(a, (s) =>
        grantFreezes(h.connection, s, owner(a), 'initial', 'Initial', 2, h.clock.now(), 'test'),
      );
      await h.connection.collection('daily_activity').insertOne({
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        userId: new Types.ObjectId(a.context.userId),
        date: '2026-12-18',
        taskCompletionCount: 1,
        events: [],
        firstActivityAt: h.clock.now(),
        lastActivityAt: h.clock.now(),
      });
      h.clock.instant = base;
      await Promise.all([
        game.summary(undefined, h.clock.now(), a.context),
        finance(a, (s) =>
          grantFreezes(
            h.connection,
            s,
            owner(a),
            'concurrent',
            'Concurrent',
            1,
            h.clock.now(),
            'test',
          ),
        ),
        finance(a, (s) =>
          createCompetitionPenalty(
            h.connection,
            s,
            owner(a),
            'concurrent',
            'Concurrent penalty',
            h.clock.now(),
          ),
        ),
      ]);
      assert.equal((await ledger(a)).balance, 1);
      assert.equal(
        await controls.countDocuments({
          ...owner(a),
          kind: 'freeze-consumption',
          date: '2026-12-19',
        }),
        1,
      );
      assert.equal(await controls.countDocuments({ ...owner(a), kind: 'freeze-forfeiture' }), 1);
      assert.equal((await ledger(a)).xpDeducted, 0);
    },
  );
  await t.test(
    'larger competitions settle in resumable bounded batches, never complete prematurely',
    async () => {
      const { users, c } = await fixture('classic', [400, 300]);
      const docs = Array.from({ length: 58 }, () => {
        const userId = new Types.ObjectId().toHexString();
        return {
          _id: c.id + ':' + userId,
          competitionId: c.id,
          userId,
          workspaceId: new Types.ObjectId().toHexString(),
          status: 'accepted',
          version: 1,
          invitedAt: new Date(base),
          acceptedAt: new Date(base),
          withdrawnAt: null,
          score: 0,
          targetAchievedAt: null,
        };
      });
      await members.insertMany(docs);
      await finish(c.id);
      let row = await h.connection.collection('competitions').findOne({ _id: c.id });
      assert.equal(row.rewardSettlement.phase, 'scores');
      await competitions.process(c.id);
      row = await h.connection.collection('competitions').findOne({ _id: c.id });
      assert.equal(row.rewardSettlement.phase, 'payouts');
      await competitions.process(c.id);
      row = await h.connection.collection('competitions').findOne({ _id: c.id });
      assert.equal(row.rewardSettlement.phase, 'complete');
      assert.equal(
        await members.countDocuments({ competitionId: c.id, rewardResult: { $exists: true } }),
        60,
      );
      const page = await competitions.detail(users[0].context.identity, c.id, 3);
      assert.equal(page.participantCount, 60);
      assert.equal(page.participants.length, 20);
      assert.equal(page.currentUser.rank, 1);
      assert.equal(page.leadingScore, 400);
      assert.equal(page.rankedCount, 60);
      const smallerPage = await competitions.detail(users[0].context.identity, c.id, 2, 5);
      assert.equal(smallerPage.participants.length, 5);
      assert.equal(smallerPage.leadingScore, 400);
    },
  );
});

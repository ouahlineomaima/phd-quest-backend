const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('server millisecond Focus tracking preserves fractional time and excludes effective/break time', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const base = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z') - 86400000;
  h.clock.instant = base;
  const actor = await h.actor('challenge-milliseconds@example.test');
  await h
    .get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    )
    .chooseEmpty(actor.context);
  const service = h.get(
    'modules/challenges/business/services/challenges.service',
    'ChallengesService',
  );
  const row = await service.create(
    {
      requestId: randomUUID(),
      title: 'Precise Focus',
      metric: 'focus',
      target: 2,
      startDate: new Date(base).toISOString().slice(0, 10),
      deadline: new Date(base + 86400000).toISOString().slice(0, 10),
    },
    actor.context,
  );
  const owner = {
    workspaceId: new Types.ObjectId(actor.context.workspaceId),
    userId: new Types.ObjectId(actor.context.userId),
  };
  await h
    .get('database/research-write.service', 'ResearchWriteService')
    .run(actor.context, ['FOCUS_MANAGE'], async (session) => {
      const sessionBase = {
        ...owner,
        state: 'stopped',
        startedAt: new Date(base - 5400000),
        endedAt: new Date(base),
      };
      await h.connection.collection('focus_sessions').insertMany(
        [
          {
            ...sessionBase,
            sessionId: randomUUID(),
            kind: 'focus',
            focusedSeconds: 3601,
            confirmedMilliseconds: 3601500,
            effectiveSeconds: 99999,
            break: { confirmedMilliseconds: 1800000 },
          },
          {
            ...sessionBase,
            sessionId: randomUUID(),
            kind: 'break',
            focusedSeconds: 10000,
            confirmedMilliseconds: 10000000,
          },
          {
            ...sessionBase,
            sessionId: randomUUID(),
            kind: 'focus',
            focusedSeconds: 9000,
            confirmedMilliseconds: 0,
          },
        ],
        { session },
      );
    });
  let saved = await h.connection.collection('personal_challenges').findOne({ _id: row.id });
  assert.equal(saved.progress, 3601500 / 3600000);
  assert.equal(saved.evidenceCount, 1);
  await service.reconcile(actor.context);
  saved = await h.connection.collection('personal_challenges').findOne({ _id: row.id });
  assert.equal(saved.progress, 3601500 / 3600000);
  assert.equal(saved.evidenceCount, 1);
});
test('personal challenges: atomic isolated tracking, immutable eligibility, durable history and safe research restore', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const base = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z') - 86400000;
  h.clock.instant = base;
  const day = (n) => new Date(base + n * 86400000).toISOString().slice(0, 10);
  const a = await h.actor('challenge-a@example.test'),
    b = await h.actor('challenge-b@example.test');
  const init = h.get(
    'modules/research-initialization/business/services/research-initialization.service',
    'ResearchInitializationService',
  );
  await init.chooseEmpty(a.context);
  await init.chooseEmpty(b.context);
  const service = h.get(
    'modules/challenges/business/services/challenges.service',
    'ChallengesService',
  );
  const writes = h.get('database/research-write.service', 'ResearchWriteService');
  const owner = { workspaceId: a.context.workspaceId, userId: a.context.userId };
  const personal = {
    workspaceId: new Types.ObjectId(owner.workspaceId),
    userId: new Types.ObjectId(owner.userId),
  };
  const fields = (metric = 'tasks', target = 20) => ({
    title: 'Synthetic challenge',
    description: '',
    personalReward: 'A book',
    metric,
    target,
    startDate: day(0),
    deadline: day(10),
    requestId: randomUUID(),
  });
  const list = () => service.list({ tab: 'active', page: 1, pageSize: 10 }, a.context);
  const write = (work) => writes.run(a.context, ['PLAN_UPDATE'], work);
  const receipt = (key, at = new Date(base), amount = 1) => ({
    ...personal,
    sourceType: 'task_completion',
    sourceId: day(0) + ':' + key,
    awardedAt: at,
    amount,
  });
  let eligible;
  await t.test(
    'concurrent overlap and idempotency, stale/ownership guards, activation locks and public DTOs',
    async () => {
      assert.equal((await h.client().request('/challenges')).status, 401);
      const input = fields();
      const inputs = [input, { ...fields(), title: 'Overlap' }];
      const created = await Promise.allSettled(inputs.map((i) => service.create(i, a.context)));
      assert.equal(
        created.filter((r) => r.status === 'fulfilled').length,
        1,
        JSON.stringify(created.map((r) => r.reason?.message)),
      );
      const winner = created.findIndex((r) => r.status === 'fulfilled');
      eligible = created[winner].value;
      const saved = await service.create(inputs[winner], a.context);
      assert.equal(saved.id, eligible.id);
      assert.equal(eligible.tier, 'bronze');
      assert.equal(eligible.locked, true);
      assert.equal(Object.hasOwn(eligible, 'userId'), false);
      assert.equal(Object.hasOwn(eligible, 'evidenceDigest'), false);
      await assert.rejects(
        () =>
          service.mutate(
            eligible.id,
            'edit',
            { ...fields(), target: 50 },
            eligible.editVersion,
            a.context,
          ),
        /locked/,
      );
      await assert.rejects(
        () => service.mutate(eligible.id, 'cancel', null, 'stale', a.context),
        /changed/,
      );
      await assert.rejects(
        () => service.mutate(eligible.id, 'cancel', null, eligible.editVersion, b.context),
        /not found/,
      );
      assert.equal(
        (await service.list({ tab: 'active', page: 1, pageSize: 10 }, b.context)).pagination.total,
        0,
      );
    },
  );
  await t.test(
    'first task identities deduplicate task/XP representations and preserve exactly-once completion evidence',
    async () => {
      await write(async (session) => {
        await h.connection.collection('xp_transactions').insertMany(
          Array.from({ length: 20 }, (_, i) => receipt('t' + i)),
          { session },
        );
        await h.connection.collection('weekly_plans').insertOne(
          {
            workspaceId: personal.workspaceId,
            weekId: day(0),
            tasks: [{ id: 't0', firstCompletedAt: new Date(base) }],
          },
          { session },
        );
      });
      const row = await h.connection
        .collection('personal_challenges')
        .findOne({ ...owner, _id: eligible.id });
      assert.equal(row.status, 'completed');
      assert.equal(row.progress, 20);
      assert.equal(row.evidenceCount, 20);
      assert.equal(row.completionEvidence.distribution, 'issued');
      const receiptCount = await h.connection
        .collection('personal_challenge_credits')
        .countDocuments({ ...owner, challengeId: row._id, kind: 'credit' });
      await service.reconcile(a.context);
      assert.equal(
        await h.connection
          .collection('personal_challenge_credits')
          .countDocuments({ ...owner, challengeId: row._id, kind: 'credit' }),
        receiptCount,
      );
      await assert.rejects(
        () => service.mutate(row._id, 'complete', null, row.editVersion, a.context),
        /history/,
      );
      const api = await a.client.request('/challenges?tab=history&page=1&pageSize=5');
      assert.equal(api.status, 200);
      assert.ok(api.body.items.some((r) => r.id === row._id));
    },
  );
  await t.test(
    'measured Focus excludes breaks, discarded/partial-period sessions and effective correction/application duplication',
    async () => {
      const c = await service.create(fields('focus', 2), a.context);
      await write(async (session) => {
        await h.connection.collection('focus_sessions').insertMany(
          [
            {
              ...personal,
              sessionId: randomUUID(),
              kind: 'focus',
              state: 'stopped',
              startedAt: new Date(base - 1000),
              endedAt: new Date(base),
              focusedSeconds: 3600,
              effectiveSeconds: 99999,
            },
            {
              ...personal,
              sessionId: randomUUID(),
              kind: 'break',
              state: 'stopped',
              startedAt: new Date(base - 1000),
              endedAt: new Date(base),
              focusedSeconds: 10000,
            },
            {
              ...personal,
              sessionId: randomUUID(),
              state: 'stopped',
              startedAt: new Date(base - 1000),
              endedAt: new Date(base),
              focusedSeconds: 10000,
              discardedAt: new Date(base),
            },
            {
              ...personal,
              sessionId: randomUUID(),
              state: 'stopped',
              startedAt: new Date(base - 86400000),
              endedAt: new Date(base),
              focusedSeconds: 10000,
            },
          ],
          { session },
        );
      });
      let row = await h.connection.collection('personal_challenges').findOne({ _id: c.id });
      assert.equal(row.progress, 1);
      await service.reconcile(a.context);
      row = await h.connection.collection('personal_challenges').findOne({ _id: c.id });
      assert.equal(row.progress, 1);
    },
  );
  await t.test(
    'goal/checkpoint first markers, revalidation exclusion, deletion-resistant credit and positive-only XP',
    async () => {
      const goal = await service.create(fields('goals', 2), a.context),
        cp = await service.create(fields('checkpoints', 2), a.context),
        xp = await service.create(fields('xp', 100), a.context);
      const original = new Types.ObjectId();
      await write(async (session) => {
        await h.connection.collection('goals').insertMany(
          [
            { _id: original, workspaceId: personal.workspaceId, firstCompletedAt: new Date(base) },
            {
              workspaceId: personal.workspaceId,
              firstCompletedAt: new Date(base - 86400000),
              completedAt: new Date(base),
            },
          ],
          { session },
        );
        await h.connection.collection('roadmap_levels').insertOne(
          {
            workspaceId: personal.workspaceId,
            checkpoints: [
              { id: 'cp', checkpointIdentity: randomUUID(), firstValidatedAt: new Date(base) },
              {
                id: 'old',
                firstValidatedAt: new Date(base - 86400000),
                validatedAt: new Date(base),
              },
            ],
          },
          { session },
        );
        await h.connection.collection('xp_transactions').insertOne(
          {
            ...personal,
            sourceType: 'test',
            sourceId: 'positive',
            awardedAt: new Date(base),
            amount: 25,
          },
          { session },
        );
        await h.connection.collection('xp_transactions').insertOne(
          {
            ...personal,
            sourceType: 'test',
            sourceId: 'negative',
            awardedAt: new Date(base),
            amount: -100,
          },
          { session },
        );
      });
      assert.equal(
        (await h.connection.collection('personal_challenges').findOne({ _id: goal.id })).progress,
        1,
      );
      assert.equal(
        (await h.connection.collection('personal_challenges').findOne({ _id: cp.id })).progress,
        1,
      );
      assert.equal(
        (await h.connection.collection('personal_challenges').findOne({ _id: xp.id })).progress,
        45,
      );
      await write(async (session) => {
        await h.connection.collection('goals').deleteOne({ _id: original }, { session });
        await h.connection
          .collection('goals')
          .insertOne(
            { workspaceId: personal.workspaceId, firstCompletedAt: new Date(base) },
            { session },
          );
      });
      assert.equal(
        (await h.connection.collection('personal_challenges').findOne({ _id: goal.id })).status,
        'completed',
      );
    },
  );
  await t.test(
    'consecutive actual active days exclude a protected day, manual completion is explicit and non-rewarding',
    async () => {
      const c = await service.create({ ...fields('days', 14), startDate: day(-14) }, a.context);
      await write(async (session) => {
        for (let i = -13; i <= 0; i++) {
          await h.connection
            .collection('xp_transactions')
            .insertOne(receipt('day' + i, new Date(base + i * 86400000)), { session });
          await h.connection
            .collection('daily_activity')
            .insertOne(
              { ...personal, date: day(i), taskCompletionCount: 1, protected: i === -7 },
              { session },
            );
        }
      });
      const row = await h.connection.collection('personal_challenges').findOne({ _id: c.id });
      assert.equal(row.progress, 7);
      assert.equal(row.status, 'active');
      const manual = await service.create(fields('manual', 20), a.context);
      assert.equal(manual.progress, 0);
      assert.equal(manual.prospectiveFreezes, 0);
      const done = await service.mutate(manual.id, 'complete', null, manual.editVersion, a.context);
      assert.equal(done.status, 'completed');
      assert.equal(done.prospectiveFreezes, 0);
      const future = await service.create(
        { ...fields('manual', 1), startDate: day(1), deadline: day(2) },
        a.context,
      );
      assert.equal(future.status, 'upcoming');
      await assert.rejects(
        () => service.mutate(future.id, 'complete', null, future.editVersion, a.context),
        /active manual/,
      );
      const cancelled = await service.mutate(
        future.id,
        'cancel',
        null,
        future.editVersion,
        a.context,
      );
      assert.equal(cancelled.status, 'cancelled');
    },
  );
  await t.test(
    'paged history and research backup compatibility, safe restored history and retained overlap reservation',
    async () => {
      const manual = await service.create(
        { ...fields('manual', 1), title: 'Portable history' },
        b.context,
      );
      const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
      const file = await backup.export(b.context);
      assert.equal(file.data.challenges.length, 1);
      const old = structuredClone(file);
      delete old.data.challenges;
      delete old.counts.challenges;
      await backup.preview(old, b.context);
      const preview = await backup.preview(file, b.context);
      await backup.restore(
        {
          backup: file,
          revision: preview.revision,
          digest: preview.digest,
          confirmation: 'REPLACE ALL DATA',
        },
        b.context,
      );
      const restored = (await service.list({ tab: 'history', page: 1, pageSize: 5 }, b.context))
        .items[0];
      assert.equal(restored.restored, true);
      assert.equal(restored.status, 'cancelled');
      assert.equal(restored.prospectiveFreezes, 0);
      assert.notEqual(restored.id, manual.id);
      const page = await service.list({ tab: 'history', page: 999, pageSize: 5 }, a.context);
      assert.equal(page.pagination.page, Math.max(1, page.pagination.totalPages));
      assert.equal(
        await h.connection
          .collection('personal_challenge_credits')
          .countDocuments({ ...owner, kind: 'reservation', challengeId: eligible.id }),
        1,
      );
      await assert.rejects(
        () => service.create(fields('tasks', 50), a.context),
        /covers this metric/,
      );
      assert.equal(
        await h.connection
          .collection('personal_challenges')
          .countDocuments({ ...owner, status: 'completed', metric: 'tasks' }),
        1,
      );
      assert.ok((await list()).pagination.total > 0);
    },
  );
});

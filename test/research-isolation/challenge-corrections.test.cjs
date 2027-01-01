const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto'),
  { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
test('challenge namespaces survive authentication startup without allowing unrelated collections', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  await h.repo.onModuleInit();
  await h.connection.createCollection('synthetic_unrelated_collection');
  await assert.rejects(() => h.repo.onModuleInit(), /unrelated collections/);
  await h.connection.dropCollection('synthetic_unrelated_collection');
  await h.repo.onModuleInit();
});
test('challenge acceptance corrections: manual modes, guarded progress and durable live-only celebrations', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const base = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z') - 86400000;
  h.clock.instant = base;
  const a = await h.actor('challenge-correction-a@example.test'),
    b = await h.actor('challenge-correction-b@example.test');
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
  const notices = h.get(
    'modules/notifications/business/services/notifications.service',
    'NotificationsService',
  );
  const input = (extra = {}) => ({
    requestId: randomUUID(),
    title: 'Manual correction',
    metric: 'manual',
    manualMode: 'simple',
    startDate: new Date(base).toISOString().slice(0, 10),
    deadline: new Date(base + 86400000).toISOString().slice(0, 10),
    ...extra,
  });
  const commands = () => h.connection.collection('personal_challenges');
  const noticeCount = (id) =>
    h.connection
      .collection('notifications')
      .countDocuments({ reference: 'challenge-completed:' + id });
  const owner = {
    workspaceId: new Types.ObjectId(a.context.workspaceId),
    userId: new Types.ObjectId(a.context.userId),
  };
  await t.test(
    'HTTP validation accepts simple without target; measurable needs positive target and meaningful unit',
    async () => {
      const simple = await a.client.request('/challenges', input());
      assert.equal(simple.status, 201);
      assert.equal(simple.body.target, 1);
      assert.equal(simple.body.manualMode, 'simple');
      assert.equal(simple.body.prospectiveFreezes, 0);
      for (const body of [
        input({ target: 3 }),
        input({ manualMode: 'measurable', target: 2 }),
        input({ manualMode: 'measurable', target: 0, manualUnit: 'papers' }),
        input({ manualMode: 'measurable', target: 2, manualUnit: '  ' }),
        input({ metric: 'tasks', target: 20 }),
      ])
        assert.equal((await a.client.request('/challenges', body)).status, 400);
    },
  );
  await t.test(
    'measurable progress does not complete automatically; stale, foreign and out-of-range updates cannot change it',
    async () => {
      let row = await service.create(
        input({ manualMode: 'measurable', target: 2.5, manualUnit: 'papers' }),
        a.context,
      );
      assert.equal(row.prospectiveFreezes, 0);
      await assert.rejects(
        () => service.mutate(row.id, 'complete', null, row.editVersion, a.context),
        /Reach the target/,
      );
      const first = row.editVersion;
      row = await service.updateProgress(
        row.id,
        { requestId: randomUUID(), progress: 1.5 },
        first,
        a.context,
      );
      assert.equal(row.progress, 1.5);
      assert.equal(row.status, 'active');
      await assert.rejects(
        () =>
          service.updateProgress(
            row.id,
            { requestId: randomUUID(), progress: 2 },
            first,
            a.context,
          ),
        /changed/,
      );
      await assert.rejects(
        () =>
          service.updateProgress(
            row.id,
            { requestId: randomUUID(), progress: 2 },
            row.editVersion,
            b.context,
          ),
        /not found/,
      );
      await assert.rejects(
        () =>
          service.updateProgress(
            row.id,
            { requestId: randomUUID(), progress: 3 },
            row.editVersion,
            a.context,
          ),
        /between zero/,
      );
      row = await service.updateProgress(
        row.id,
        { requestId: randomUUID(), progress: 2.5 },
        row.editVersion,
        a.context,
      );
      assert.equal(row.status, 'active');
      assert.equal(await noticeCount(row.id), 0);
      row = await service.mutate(row.id, 'complete', null, row.editVersion, a.context);
      assert.equal(row.status, 'completed');
      assert.equal(await noticeCount(row.id), 1);
      await service.reconcile(a.context);
      assert.equal(await noticeCount(row.id), 1);
      await assert.rejects(
        () => service.mutate(row.id, 'complete', null, row.editVersion, a.context),
        /history/,
      );
    },
  );
  await t.test(
    'legacy unitless targets/history survive read/edit; backups round-trip both new modes without rewards',
    async () => {
      const old = input({ title: 'Legacy history', target: 20 });
      delete old.manualMode;
      let legacy = await service.create(old, b.context);
      assert.equal(legacy.target, 20);
      assert.equal(legacy.manualMode, 'simple');
      assert.equal(legacy.manualLegacy, true);
      assert.equal(legacy.manualUnit, '');
      legacy = await service.mutate(
        legacy.id,
        'edit',
        { ...old, target: undefined, manualMode: 'simple', title: 'Legacy edited' },
        legacy.editVersion,
        b.context,
      );
      assert.equal(legacy.target, 20);
      assert.equal((await commands().findOne({ _id: legacy.id })).manualMode == null, true);
      await service.create(
        input({
          title: 'Measurable backup',
          manualMode: 'measurable',
          target: 4,
          manualUnit: 'chapters',
        }),
        b.context,
      );
      await service.create(input({ title: 'Simple backup' }), b.context);
      const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
      const file = await backup.export(b.context);
      const p = await backup.preview(file, b.context);
      await backup.restore(
        { backup: file, revision: p.revision, digest: p.digest, confirmation: 'REPLACE ALL DATA' },
        b.context,
      );
      const rows = (await service.list({ tab: 'history', page: 1, pageSize: 10 }, b.context)).items;
      assert.equal(rows.length, 3);
      assert.equal(rows.find((r) => r.title === 'Measurable backup').manualUnit, 'chapters');
      assert.equal(rows.find((r) => r.title === 'Legacy edited').target, 20);
      assert.ok(rows.every((r) => r.prospectiveFreezes === 0 && r.restored));
    },
  );
  await t.test(
    'automatic completion publishes one challenge milestone, and claims deduplicate across tabs/accounts',
    async () => {
      const row = await service.create(
        input({ metric: 'xp', manualMode: undefined, target: 1 }),
        a.context,
      );
      await writes.run(a.context, ['PLAN_UPDATE'], (session) =>
        h.connection.collection('xp_transactions').insertOne(
          {
            ...owner,
            sourceType: 'synthetic',
            sourceId: randomUUID(),
            amount: 1,
            awardedAt: new Date(base),
          },
          { session },
        ),
      );
      assert.equal((await commands().findOne({ _id: row.id })).status, 'completed');
      assert.equal(await noticeCount(row.id), 1);
      const notice = await h.connection
        .collection('notifications')
        .findOne({ reference: 'challenge-completed:' + row.id });
      const since = new Date(base - 1000).toISOString();
      const claims = await Promise.all([
        notices.claimPresentations(a.context.identity, [notice._id], since),
        notices.claimPresentations(a.context.identity, [notice._id], since),
      ]);
      assert.equal(
        claims.reduce((n, r) => n + r.items.length, 0),
        1,
      );
      const presented = claims.flatMap((r) => r.items)[0];
      assert.equal(presented.milestone, true);
      assert.equal(presented.desktopTitle, 'Challenge completed');
      assert.equal(presented.route, '/app/challenges');
      assert.equal(
        (await notices.claimPresentations(b.context.identity, [notice._id], since)).items.length,
        0,
      );
      await service.reconcile(a.context);
      assert.equal(await noticeCount(row.id), 1);
    },
  );
  await t.test(
    'bounded historical catch-up, reload and restored/completed history never mint completion celebrations',
    async () => {
      const row = await service.create(
        input({ metric: 'xp', manualMode: undefined, target: 205 }),
        a.context,
      );
      await h.connection.collection('xp_transactions').insertMany(
        Array.from({ length: 250 }, () => ({
          ...owner,
          sourceType: 'synthetic',
          sourceId: randomUUID(),
          amount: 1,
          awardedAt: new Date(base),
        })),
      );
      await service.reconcile(a.context);
      assert.equal((await commands().findOne({ _id: row.id })).status, 'completed');
      assert.equal(await noticeCount(row.id), 0);
      await service.reconcile(a.context);
      assert.equal(await noticeCount(row.id), 0);
      assert.equal(await h.connection.collection('notification_outbox').countDocuments(), 0);
    },
  );
});

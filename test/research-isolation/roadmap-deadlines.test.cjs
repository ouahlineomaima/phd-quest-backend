const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('./helpers.cjs');
const {
  defaultReminderSettings,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
test('roadmap dates and durable deadline reminders preserve progression and compatibility', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const base = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z') - 86400000;
  h.clock.instant = base;
  const clientFactory = h.client;
  h.client = () => {
    const client = clientFactory();
    const request = client.request.bind(client);
    client.request = async (...args) => {
      const r = await request(...args);
      if (args[0] === '/auth/register' && r.status !== 202)
        throw Error(
          'Synthetic registration: ' + r.status + ' ' + r.body.code + ' ' + r.body.message,
        );
      return r;
    };
    return client;
  };
  const day = (n) => new Date(base + n * 86400000).toISOString().slice(0, 10);
  const a = await h.actor('deadlines-a@example.test'),
    b = await h.actor('deadlines-b@example.test');
  const init = h.get(
    'modules/research-initialization/business/services/research-initialization.service',
    'ResearchInitializationService',
  );
  await init.initialize(a.context);
  await init.initialize(b.context);
  const manager = h.get(
    'modules/roadmap/business/services/roadmap-management.service',
    'RoadmapManagementService',
  );
  const reminders = h.get(
    'modules/notifications/business/services/reminders.service',
    'RemindersService',
  );
  const preferences = h.get(
    'modules/notifications/business/services/notification-preferences.service',
    'NotificationPreferencesService',
  );
  const view = (ctx = a.context) => manager.structure(ctx);
  const cmd = async (command, ctx = a.context) =>
    manager.execute({ revision: (await view(ctx)).revision, command }, ctx);
  let state = await view();
  const level = state.levels[1],
    camp = state.levels[0];
  const prefs = await preferences.read(a.context.identity);
  const input = Object.fromEntries(
    [
      'version',
      'categories',
      'reminders',
      'leadMinutes',
      'dailyHour',
      'quietStart',
      'quietEnd',
      'reminderSettings',
      'reminderSound',
      'celebrations',
      'desktopDetails',
      'notificationQuiet',
    ].map((k) => [k, prefs[k]]),
  );
  input.reminderSettings = defaultReminderSettings('UTC');
  input.reminderSettings.quietEnabled = false;
  await preferences.save(a.context.identity, input);
  const xpBefore = await h.connection.collection('xp_transactions').countDocuments();
  await t.test(
    'optional dates, guarded edits, normal preference and strict date validation',
    async () => {
      await cmd({ type: 'edit-level', levelId: level.id, title: level.title, targetDate: day(8) });
      await cmd({ type: 'set-defense-target', targetDate: day(31) });
      assert.equal((await view()).levels[1].targetDate, day(8));
      assert.equal((await view()).defenseTargetDate, day(31));
      assert.equal(await h.connection.collection('xp_transactions').countDocuments(), xpBefore);
      await assert.rejects(
        cmd({
          type: 'edit-level',
          levelId: level.id,
          title: level.title,
          targetDate: '2027-02-30',
        }),
        (e) => e.getStatus() === 400,
      );
      await assert.rejects(
        cmd(
          { type: 'edit-level', levelId: level.id, title: level.title, targetDate: day(9) },
          b.context,
        ),
        (e) => e.getStatus() === 404,
      );
      await assert.rejects(
        manager.execute(
          { revision: 0, command: { type: 'set-defense-target', targetDate: null } },
          a.context,
        ),
        (e) => e.getStatus() === 409,
      );
      const appearance = await preferences.readMapAppearance(a.context.identity);
      await preferences.saveMapAppearance(a.context.identity, {
        version: appearance.version,
        appearance: 'normal',
      });
      assert.equal((await preferences.readMapAppearance(a.context.identity)).appearance, 'normal');
    },
  );
  const scan = async () => {
    await reminders.discover();
    await reminders.discover();
  };
  await t.test(
    'bounded discovery, delivery deduplication and no historical replay after date edits',
    async () => {
      await scan();
      let jobs = await h.connection
        .collection('notification_reminders')
        .find({ workspaceId: a.context.workspaceId, kind: { $in: ['levels', 'defense'] } })
        .toArray();
      assert.ok(jobs.some((j) => j.kind === 'levels' && j.leadMinutes === 10080));
      assert.ok(jobs.some((j) => j.kind === 'defense' && j.leadMinutes === 43200));
      const count = jobs.length;
      await scan();
      assert.equal(
        await h.connection
          .collection('notification_reminders')
          .countDocuments({ workspaceId: a.context.workspaceId }),
        count,
      );
      h.clock.instant = base + 86400000;
      await Promise.all([reminders.drain(), reminders.drain()]);
      const history = {
        workspaceId: a.context.workspaceId,
        reminderKind: { $in: ['levels', 'defense'] },
      };
      assert.equal(await h.connection.collection('notifications').countDocuments(history), 2);
      await cmd({ type: 'edit-level', levelId: level.id, title: level.title, targetDate: day(10) });
      await cmd({ type: 'edit-level', levelId: level.id, title: level.title, targetDate: day(8) });
      await scan();
      await reminders.drain();
      assert.equal(await h.connection.collection('notifications').countDocuments(history), 2);
    },
  );
  await t.test(
    'date removal and actual level completion suppress outstanding reminders',
    async () => {
      await cmd({ type: 'set-defense-target', targetDate: day(9) });
      await scan();
      await cmd({ type: 'set-defense-target', targetDate: null });
      assert.equal(
        await h.connection.collection('notification_reminders').countDocuments({
          workspaceId: a.context.workspaceId,
          kind: 'defense',
          state: 'pending',
        }),
        0,
      );
      for (const current of [camp, level]) {
        for (const cp of (await view()).levels
          .find((l) => l.id === current.id)
          .checkpoints.filter((c) => c.mandatory))
          await cmd({
            type: 'validate-checkpoint',
            levelId: current.id,
            checkpointIdentity: cp.checkpointIdentity,
            completed: true,
          });
        await cmd({ type: 'complete-level', levelId: current.id, confirm: true });
      }
      const completed = (await view()).levels[1];
      await cmd({ type: 'edit-level', levelId: level.id, title: level.title, targetDate: day(9) });
      await scan();
      assert.deepEqual((await view()).levels[1].completedAt, completed.completedAt);
      assert.equal(
        await h.connection.collection('notification_reminders').countDocuments({
          workspaceId: a.context.workspaceId,
          kind: 'levels',
          sourceId: level.id,
          state: 'pending',
        }),
        0,
      );
      await cmd({ type: 'edit-level', levelId: level.id, title: level.title, targetDate: null });
      assert.equal((await view()).levels[1].targetDate, null);
    },
  );
  await t.test('dated backups and v2 import previews remain compatible', async () => {
    await cmd({ type: 'set-defense-target', targetDate: day(40) });
    const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    const file = await backup.export(a.context);
    assert.equal(file.data.roadmapState[0].defenseTargetDate, day(40));
    await backup.preview(file, b.context);
    const importer = h.get(
      'modules/roadmap/business/services/roadmap-import.service',
      'RoadmapImportService',
    );
    const template = {
      schemaVersion: 2,
      roadmapId: 'deadline-template',
      title: 'Deadline template',
      years: [{ id: 'research', title: 'Research' }],
      levels: [
        {
          phase: 'preparation',
          yearId: null,
          title: 'Preparation Camp',
          description: '',
          objectives: [],
          checkpoints: [{ id: 'ready', title: 'Ready', required: true }],
        },
        {
          phase: 'research',
          yearId: 'research',
          title: 'Research',
          description: '',
          objectives: [],
          checkpoints: [{ id: 'review', title: 'Review', required: true }],
        },
      ],
    };
    template.defenseTargetDate = day(40);
    template.levels[1].targetDate = day(12);
    const preview = await importer.preview(template, b.context);
    assert.equal(preview.roadmap.levels[1].targetDate, day(12));
    await importer.confirm(
      {
        roadmap: preview.roadmap,
        revision: preview.revision,
        digest: preview.digest,
        confirmation: 'REPLACE ROADMAP',
      },
      b.context,
    );
    assert.equal((await view(b.context)).defenseTargetDate, day(40));
    assert.equal((await view(b.context)).levels[1].targetDate, day(12));
    const recovery = await backup.preview(file, b.context);
    const {
      RESTORE_CONFIRMATION,
    } = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');
    await backup.restore(
      {
        backup: file,
        revision: recovery.revision,
        digest: recovery.digest,
        confirmation: RESTORE_CONFIRMATION,
      },
      b.context,
    );
    assert.equal((await view(b.context)).defenseTargetDate, day(40));
  });
});

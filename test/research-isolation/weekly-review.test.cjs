const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const {
  defaultPreferences,
  defaultReminderSettings,
  noticeKey,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const {
  RESTORE_CONFIRMATION,
} = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');

test(
  'Feature 14: weekly review lifecycle, isolation, backup and reminders',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    h.clock.instant = Date.parse('2026-12-26T17:55:00Z');
    const a = await h.actor('weekly-review-a@example.test'),
      b = await h.actor('weekly-review-b@example.test');
    const init = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
    await init.chooseEmpty(a.context);
    await init.chooseEmpty(b.context);
    const service = h.get(
      'modules/weekly-plans/business/services/weekly-reviews.service',
      'WeeklyReviewsService',
    );
    const model = h.connection.model('WeeklyPlan'),
      workspaceId = new Types.ObjectId(a.context.workspaceId);
    const create = async (weekId, title = 'Synthetic review week') =>
      model.create({
        workspaceId,
        schemaVersion: 1,
        weekId,
        startDate: weekId,
        endDate: new Date(Date.parse(weekId + 'T12:00Z') + 6 * 86400000).toISOString().slice(0, 10),
        title,
        objectives: [],
        tasks: [
          {
            id: 'one',
            title: 'Synthetic research',
            date: weekId,
            estimatedMinutes: 30,
            xpReward: 5,
            priority: 'medium',
            isOptional: false,
            deliverable: 'Notes',
          },
          {
            id: 'two',
            title: 'Unfinished research',
            date: weekId,
            estimatedMinutes: 60,
            xpReward: 10,
            priority: 'medium',
            isOptional: false,
            deliverable: 'Notes',
          },
        ],
      });
    const plan = await create('2026-12-20'),
      id = String(plan._id);
    const old = await create('2026-12-13'),
      future = await create('2026-12-27');
    const read = () => service.read(id, a.context);
    let draft, completed;
    const sideEffects = async () => {
      const names = [
        'xp_transactions',
        'daily_activity',
        'achievements',
        'personal_challenges',
        'personal_challenge_credits',
        'streak_segment_history',
        'notifications',
        'notification_outbox',
      ];
      return Promise.all(
        names.map(async (name) => [
          name,
          await h.connection.collection(name).find({}).sort({ _id: 1 }).toArray(),
        ]),
      );
    };
    await t.test(
      'current/past eligibility, future rejection and unstarted reads do not persist reviews',
      async () => {
        assert.equal((await read()).status, 'not-started');
        assert.equal((await service.read(String(old._id), a.context)).status, 'not-started');
        await assert.rejects(service.read(String(future._id), a.context), /not started/);
        assert.equal((await model.findById(id).lean()).review, undefined);
        assert.equal((await read()).satisfaction, null);
        const http = await a.client.request('/weekly-plans/' + id + '/review');
        assert.equal(http.status, 200, JSON.stringify(http.body));
        assert.equal((await b.client.request('/weekly-plans/' + id + '/review')).status, 404);
      },
    );
    await t.test('explicit draft, bounded optional fields, stale and foreign writes', async () => {
      const baseline = await sideEffects();
      draft = await service.change(
        id,
        { action: 'draft', revision: 0, reflections: { wentWell: 'A useful discovery' } },
        a.context,
      );
      assert.equal(draft.status, 'draft');
      assert.equal(draft.reflections.learned, '');
      assert.equal((await read()).reflections.wentWell, 'A useful discovery');
      await assert.rejects(
        service.change(id, { action: 'draft', revision: 0 }, a.context),
        /changed/,
      );
      await assert.rejects(
        async () =>
          service.change(id, { action: 'draft', revision: 1, satisfaction: 6 }, a.context),
        /Check the review/,
      );
      await assert.rejects(
        async () =>
          service.change(
            id,
            { action: 'draft', revision: 1, reflections: { learned: 'x'.repeat(2001) } },
            a.context,
          ),
        /Check the review/,
      );
      await assert.rejects(
        async () =>
          service.change(
            id,
            { action: 'draft', revision: 1, reflections: { unknown: 'bad' } },
            a.context,
          ),
        /Check the review/,
      );
      await assert.rejects(
        service.change(id, { action: 'complete', revision: 0 }, b.context),
        /not found/,
      );
      assert.deepEqual(await sideEffects(), baseline);
    });
    await t.test(
      'live summary reuses actual task, weekly XP, scoped goals and active-day definitions',
      async () => {
        const progress = h.get(
          'modules/weekly-plans/business/services/task-progress.service',
          'TaskProgressService',
        );
        await progress.change(id, 'one', 'complete', 45, a.context);
        const goals = h.connection.model('Goal');
        await goals.create({
          workspaceId,
          title: 'Weekly outcome',
          type: 'weekly',
          scope: 'weekly',
          weekId: plan.weekId,
          status: 'active',
        });
        await goals.create({
          workspaceId: new Types.ObjectId(b.context.workspaceId),
          title: 'Foreign outcome',
          type: 'weekly',
          scope: 'weekly',
          weekId: plan.weekId,
          status: 'completed',
        });
        const live = await read();
        assert.deepEqual(live.summary, {
          totalTasks: 2,
          completedTasks: 1,
          earnedXp: 5,
          totalGoals: 1,
          validatedGoals: 0,
          estimatedMinutes: 90,
          actualMinutes: 45,
          activeDays: 1,
        });
        // A protected day without actual task activity must not become an active day.
        assert.equal(live.summary.activeDays, 1);
        const snapshot = await progress.read(id, a.context);
        assert.equal(snapshot.plan.reviewStatus, 'draft');
        assert.equal(snapshot.plan.reviewEligible, true);
        assert.equal(
          (await progress.read(String(future._id), a.context)).plan.reviewEligible,
          false,
        );
      },
    );
    await t.test(
      'concurrent empty completion freezes once without gamification; restart reads persist',
      async () => {
        const baseline = await sideEffects(),
          command = { action: 'complete', revision: draft.revision };
        const results = await Promise.all([
          service.change(id, command, a.context),
          service.change(id, command, a.context),
        ]);
        completed = results[0];
        assert.deepEqual(
          JSON.parse(JSON.stringify(results[0])),
          JSON.parse(JSON.stringify(results[1])),
        );
        assert.equal(completed.status, 'completed');
        assert.equal(completed.revision, 2);
        assert.equal(completed.summary.completedTasks, 1);
        assert.deepEqual(await sideEffects(), baseline);
        const persisted = await model.findById(id).lean();
        assert.equal(persisted.review.completedAt.toISOString(), completed.completedAt);
        assert.deepEqual((await read()).summary, completed.summary);
        // A new service instance reading the same durable repository cannot reset the review.
        const restarted = new service.constructor(
          service.plans,
          service.reviews,
          service.gamification,
          service.clock,
          service.writes,
          service.connection,
        );
        assert.deepEqual(await restarted.read(id, a.context), await read());
      },
    );
    await t.test(
      'later plan changes and completed-reflection edits preserve snapshot and time',
      async () => {
        await model.updateOne({ _id: id }, { $set: { 'tasks.1.estimatedMinutes': 120 } });
        const edited = await service.change(
          id,
          {
            action: 'edit',
            revision: completed.revision,
            satisfaction: 4,
            reflections: { learned: 'A retained insight' },
          },
          a.context,
        );
        assert.deepEqual(edited.summary, completed.summary);
        assert.equal(edited.completedAt, completed.completedAt);
        assert.equal(edited.satisfaction, 4);
        assert.equal(edited.reflections.learned, 'A retained insight');
        await assert.rejects(
          service.change(id, { action: 'draft', revision: edited.revision }, a.context),
          /Reload/,
        );
        await assert.rejects(
          service.change(id, { action: 'complete', revision: 0 }, a.context),
          /already completed/,
        );
        completed = edited;
      },
    );
    await t.test(
      'export/restore includes review; old files without reviews remain valid; plan deletion removes it',
      async () => {
        const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
        const file = await backup.export(a.context);
        const exported = file.data.weeklyPlans.find((p) => p.id === id);
        assert.ok(exported.review);
        assert.deepEqual(exported.review.snapshot, completed.summary);
        const restore = async (data) => {
          const preview = await backup.preview(data, a.context);
          await backup.restore(
            {
              backup: data,
              revision: preview.revision,
              digest: preview.digest,
              confirmation: RESTORE_CONFIRMATION,
            },
            a.context,
          );
        };
        await restore(file);
        // Restores remap IDs consistently; find the authoritative restored plan.
        const restored = await model.findOne({ workspaceId, weekId: plan.weekId }).lean();
        assert.deepEqual(
          (await service.read(String(restored._id), a.context)).summary,
          completed.summary,
        );
        const legacy = structuredClone(file);
        for (const p of legacy.data.weeklyPlans) delete p.review;
        await restore(legacy);
        const fresh = await model.findOne({ workspaceId, weekId: plan.weekId }).lean();
        assert.equal((await service.read(String(fresh._id), a.context)).status, 'not-started');
        const planner = h.get(
          'modules/weekly-plans/business/services/weekly-planning.service',
          'WeeklyPlanningService',
        );
        // Deletion uses the existing guarded planning protocol rather than a new review command.
        const removable = await model.findOne({ workspaceId, weekId: old.weekId }).lean();
        await service.change(String(removable._id), { action: 'draft', revision: 0 }, a.context);
        const currentRemovable = await model.findById(removable._id).lean();
        const command = {
          requestId: randomUUID(),
          kind: 'delete-plan',
          planId: String(removable._id),
          confirmation: 'DELETE PLAN',
          editVersion: h
            .get(
              'modules/weekly-plans/persistence/repositories/weekly-plans.repository',
              'WeeklyPlansRepository',
            )
            .toResponse(currentRemovable).editVersion,
        };
        const preview = await planner.preview(command, a.context);
        await planner.confirm(
          { command: preview.command, revision: preview.revision, digest: preview.digest },
          a.context,
        );
        await assert.rejects(service.read(String(removable._id), a.context), /not found/);
      },
    );
    await t.test(
      'Saturday reminder: timezone, deduplication, deep link, completion suppression and no historical replay',
      async () => {
        let reminderPlan = await model.findOne({ workspaceId, weekId: plan.weekId }).lean();
        h.clock.instant = Date.parse('2026-12-26T18:05:00Z');
        const preferences = defaultPreferences(a.context.userId, a.context.workspaceId);
        preferences.reminderSettings = defaultReminderSettings('UTC');
        preferences.reminderSettings.quietEnabled = false;
        for (const kind of Object.keys(preferences.reminders))
          preferences.reminders[kind] = kind === 'weekly';
        await h.connection
          .collection('notification_preferences')
          .replaceOne({ _id: preferences._id }, preferences, { upsert: true });
        const reminders = h.get(
          'modules/notifications/business/services/reminders.service',
          'RemindersService',
        );
        await reminders.discover();
        await reminders.discover();
        const jobs = await h.connection
          .collection('notification_reminders')
          .find({ userId: a.context.userId, kind: 'weekly' })
          .toArray();
        assert.equal(jobs.length, 1);
        const job = jobs[0];
        assert.equal(job.dueAt.toISOString(), '2026-12-26T18:00:00.000Z');
        assert.equal(job.route, '/app/weekly-plan/' + reminderPlan._id + '/review');
        assert.equal(
          await h.connection.transaction((s) => reminders.current(job, preferences, 'UTC', s)),
          true,
        );
        await reminders.drain();
        assert.equal(
          (await h.connection.collection('notification_reminders').findOne({ _id: job._id })).state,
          'delivered',
        );
        const delivered = await h.connection
          .collection('notifications')
          .countDocuments({ recipient: a.context.userId, reference: 'reminder:' + job._id });
        assert.equal(delivered, 1);
        await reminders.discover();
        await reminders.drain();
        assert.equal(
          await h.connection
            .collection('notifications')
            .countDocuments({ recipient: a.context.userId, reference: 'reminder:' + job._id }),
          delivered,
        );
        // Restore remaps plan IDs, but the user/week reminder occurrence must not replay.
        const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
        const file = await backup.export(a.context),
          proof = await backup.preview(file, a.context);
        await backup.restore(
          {
            backup: file,
            revision: proof.revision,
            digest: proof.digest,
            confirmation: RESTORE_CONFIRMATION,
          },
          a.context,
        );
        reminderPlan = await model.findOne({ workspaceId, weekId: plan.weekId }).lean();
        await reminders.discover();
        await reminders.discover();
        assert.equal(
          await h.connection
            .collection('notification_reminders')
            .countDocuments({ userId: a.context.userId, kind: 'weekly' }),
          1,
        );
        await service.change(
          String(reminderPlan._id),
          { action: 'complete', revision: 0 },
          a.context,
        );
        assert.equal(
          await h.connection.transaction((s) => reminders.current(job, preferences, 'UTC', s)),
          false,
        );
        await reminders.drain();
        assert.equal(
          (await h.connection.collection('notification_reminders').findOne({ _id: job._id })).state,
          'delivered',
        );
        h.clock.instant += 86400000;
        assert.equal(
          await h.connection.transaction((s) => reminders.current(job, preferences, 'UTC', s)),
          false,
        );
        await reminders.discover();
        await reminders.discover();
        assert.equal(
          await h.connection.collection('notification_reminders').countDocuments({
            userId: a.context.userId,
            sourceVersion: 'week:2026-12-20',
            kind: 'weekly',
          }),
          1,
        );
        const nextJob = await h.connection
          .collection('notification_reminders')
          .findOne({ userId: a.context.userId, kind: 'weekly', sourceVersion: 'week:2026-12-27' });
        assert.ok(nextJob);
        await service.change(nextJob.sourceId, { action: 'complete', revision: 0 }, a.context);
        assert.equal(
          (await h.connection.collection('notification_reminders').findOne({ _id: nextJob._id }))
            .state,
          'obsolete',
        );
        assert.equal(
          job._id,
          noticeKey(
            a.context.userId,
            a.context.workspaceId,
            'weekly',
            'week:2026-12-20',
            'week:2026-12-20',
            'daily',
          ),
        );
      },
    );
  },
);

const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Types } = require('mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  defaultReminderSettings,
  noticeKey,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
test(
  'clarified reminder schedules, persistence, recalc and delivery',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    let restarted;
    t.after(async () => {
      if (restarted) await restarted.close();
      await h.close();
    });
    const base = Date.parse(new Date().toISOString().slice(0, 10) + 'T16:00:00Z');
    h.clock.instant = base;
    const a = await h.actor('reminder-owner@example.test'),
      b = await h.actor('reminder-other@example.test'),
      db = h.connection,
      ws = new Types.ObjectId(a.context.workspaceId),
      userId = new Types.ObjectId(a.context.userId);
    const reminders = h.get(
        'modules/notifications/business/services/reminders.service',
        'RemindersService',
      ),
      preferences = h.get(
        'modules/notifications/business/services/notification-preferences.service',
        'NotificationPreferencesService',
      ),
      notices = h.get(
        'modules/notifications/business/services/notifications.service',
        'NotificationsService',
      );
    const today = new Date(base).toISOString().slice(0, 10),
      tomorrow = new Date(base + 86400000).toISOString().slice(0, 10),
      yesterday = new Date(base - 86400000).toISOString().slice(0, 10),
      week = new Date(base - new Date(base).getUTCDay() * 86400000).toISOString().slice(0, 10);
    let input;
    const save = async () => {
      const result = ok(await a.client.request('/notifications/preferences', input));
      input.version = result.version;
      return result;
    };
    const discover = async () => {
      await reminders.discover();
      await reminders.discover();
    };
    const planId = new Types.ObjectId(),
      meetingId = new Types.ObjectId(),
      workGoal = new Types.ObjectId(),
      readyGoal = new Types.ObjectId();
    await t.test(
      'defaults, per-account settings, strict API and independent timezone persistence',
      async () => {
        const p = ok(await a.client.request('/notifications/preferences'));
        assert.deepEqual(p.reminderSettings.rules.meetings.leadMinutes, [1440, 60]);
        assert.equal(p.reminderCapabilities.weeklyReviewCompletion, false);
        const {
          version,
          categories,
          reminders: enabled,
          leadMinutes,
          dailyHour,
          quietStart,
          quietEnd,
        } = p;
        input = {
          version,
          categories,
          reminders: enabled,
          leadMinutes,
          dailyHour,
          quietStart,
          quietEnd,
          reminderSettings: defaultReminderSettings('UTC'),
        };
        input.reminderSettings.rules.tasks.time = '17:15';
        input.reminderSettings.quietEnabled = false;
        input.reminderSettings.rules.goals.leadMinutes = [360];
        await save();
        assert.equal(
          ok(await a.client.request('/notifications/preferences')).reminderSettings.rules.tasks
            .time,
          '17:15',
        );
        assert.equal(ok(await b.client.request('/notifications/preferences')).version, 0);
        assert.equal(
          (
            await a.client.request('/notifications/preferences', {
              ...input,
              reminderSettings: { ...input.reminderSettings, timezone: 'Invalid/Zone' },
            })
          ).status,
          400,
        );
        assert.equal(
          (await a.client.request('/notifications/preferences', { ...input, version: 0 })).status,
          409,
        );
      },
    );
    await t.test(
      'grouped tasks, distinct meeting leads, active competitions and exact daily defaults',
      async () => {
        await db.collection('weekly_plans').insertOne({
          _id: planId,
          workspaceId: ws,
          weekId: week,
          tasks: [
            { id: 'a', date: today, status: 'pending' },
            { id: 'b', date: today, status: 'pending' },
            { id: 'done', date: today, status: 'completed' },
          ],
        });
        for (const [id, link] of [
          [workGoal, 'a'],
          [readyGoal, 'done'],
        ])
          await db.collection('goals').insertOne({
            _id: id,
            workspaceId: ws,
            status: 'active',
            targetDate: tomorrow,
            linkedTaskIds: [week + ':' + link],
          });
        await db.collection('supervisor_meetings').insertOne({
          _id: meetingId,
          workspaceId: ws,
          scheduledAt: new Date(base + 26 * 3600000),
          status: 'scheduled',
          archivedAt: null,
        });
        for (const [id, state] of [
          ['ongoing', 'active'],
          ['not-started', 'scheduled'],
        ]) {
          await db.collection('competitions').insertOne({
            _id: id,
            state,
            startsAt: new Date(base - 3600000),
            endsAt: new Date(base + 26 * 3600000),
          });
          await db.collection('competition_members').insertOne({
            _id: id + '-member',
            competitionId: id,
            userId: a.context.userId,
            workspaceId: a.context.workspaceId,
            status: 'accepted',
          });
        }
        await db
          .collection('daily_activity')
          .insertOne({ workspaceId: ws, userId, date: yesterday, taskCompletionCount: 1 });
        await discover();
        assert.equal(
          await db.collection('notification_reminders').countDocuments({ kind: 'tasks' }),
          1,
        );
        assert.equal(
          (
            await db.collection('notification_reminders').findOne({ kind: 'tasks' })
          ).dueAt.toISOString(),
          today + 'T17:15:00.000Z',
        );
        assert.equal(
          (
            await db.collection('notification_reminders').findOne({ kind: 'streak' })
          ).dueAt.toISOString(),
          today + 'T21:00:00.000Z',
        );
        const meetings = await db
          .collection('notification_reminders')
          .find({ kind: 'meetings' })
          .toArray();
        assert.deepEqual(
          meetings.map((j) => j.leadMinutes).sort((a, b) => a - b),
          [60, 1440],
        );
        assert.equal(
          await db.collection('notification_reminders').countDocuments({ kind: 'competitions' }),
          1,
        );
        assert.equal(
          await db.collection('notification_reminders').countDocuments({ kind: 'weekly' }),
          0,
        );
      },
    );
    await t.test(
      'delivery rechecks remaining task counts and goal validation readiness without changing research',
      async () => {
        h.clock.instant = Date.parse(today + 'T17:15:00Z');
        await reminders.drain();
        const task = await db.collection('notifications').findOne({ reminderKind: 'tasks' });
        assert.equal(task.title, '2 unfinished tasks today');
        assert.equal(await db.collection('xp_transactions').countDocuments({}), 0);
        h.clock.instant = Date.parse(today + 'T18:00:00Z');
        await reminders.drain();
        const goals = await db
          .collection('notifications')
          .find({ reminderKind: 'goals' })
          .toArray();
        assert.equal(goals.length, 2);
        assert.ok(goals.some((n) => n.description.includes('1 linked task remains')));
        assert.ok(goals.some((n) => n.description.includes('Ready for manual validation')));
        assert.equal(
          await db.collection('notifications').countDocuments({ reminderKind: 'meetings' }),
          1,
        );
        await db
          .collection('goals')
          .updateOne({ _id: workGoal }, { $set: { status: 'completed' } });
        const notice = goals.find((g) => g.route.endsWith(String(workGoal)));
        assert.equal(await notices.researchCurrent(a.context.identity, notice), false);
      },
    );
    await t.test(
      'global disable, cancellation and future recalculation preserve history and delivered identities',
      async () => {
        const history = await db.collection('notifications').countDocuments({}),
          task = await db.collection('notification_reminders').findOne({ kind: 'tasks' });
        input.reminderSettings.enabled = false;
        await save();
        assert.equal(
          await db
            .collection('notification_reminders')
            .countDocuments({ state: { $in: ['pending', 'processing'] } }),
          0,
        );
        assert.equal(await db.collection('notifications').countDocuments({}), history);
        input.reminderSettings.enabled = true;
        input.reminderSettings.rules.tasks.time = '19:35';
        input.reminderSettings.rules.meetings.leadMinutes = [120];
        await save();
        await discover();
        assert.equal(
          (await db.collection('notification_reminders').findOne({ _id: task._id })).state,
          'delivered',
        );
        assert.equal(
          await db.collection('notification_reminders').countDocuments({ kind: 'tasks' }),
          1,
        );
        const future = await db
          .collection('notification_reminders')
          .findOne({ kind: 'meetings', state: 'pending' });
        assert.equal(future.leadMinutes, 120);
        assert.equal(await db.collection('notifications').countDocuments({}), history);
        await db
          .collection('supervisor_meetings')
          .updateOne({ _id: meetingId }, { $set: { status: 'completed' } });
        const p = await db
          .collection('notification_preferences')
          .findOne({ _id: noticeKey(a.context.userId, a.context.workspaceId) });
        assert.equal(
          await h
            .get('modules/social/persistence/repositories/social.repository', 'SocialRepository')
            .read((s) => reminders.current(future, p, 'UTC', s)),
          false,
        );
      },
    );
    await t.test(
      'minute quiet deferral expires safely and independent channel gates remain authoritative',
      async () => {
        input.reminderSettings.quietEnabled = true;
        input.reminderSettings.quietStart = '20:45';
        input.reminderSettings.quietEnd = '08:10';
        await save();
        await discover();
        h.clock.instant = Date.parse(today + 'T21:00Z');
        await reminders.drain();
        const risk = await db
          .collection('notification_reminders')
          .findOne({ kind: 'streak', state: 'pending' });
        assert.ok(risk);
        assert.equal(risk.dueAt.toISOString(), today + 'T21:30:00.000Z');
        assert.equal(
          await db.collection('notifications').countDocuments({ reminderKind: 'streak' }),
          0,
        );
        h.clock.instant = Date.parse(tomorrow + 'T09:00Z');
        await reminders.drain();
        assert.equal(
          (await db.collection('notification_reminders').findOne({ _id: risk._id })).state,
          'obsolete',
        );
      },
    );
    await t.test(
      'overdue catch-up coalesces missed event leads instead of sending a burst',
      async () => {
        if (!input) {
          const p = await preferences.read(a.context.identity);
          input = {
            version: p.version,
            categories: p.categories,
            reminders: p.reminders,
            leadMinutes: p.leadMinutes,
            dailyHour: p.dailyHour,
            quietStart: p.quietStart,
            quietEnd: p.quietEnd,
            reminderSettings: defaultReminderSettings('UTC'),
          };
        }
        input.reminderSettings.rules.meetings.leadMinutes = [1440, 60];
        await save();
        const at = h.clock.now(),
          id = new Types.ObjectId();
        await db.collection('supervisor_meetings').insertOne({
          _id: id,
          workspaceId: ws,
          status: 'scheduled',
          archivedAt: null,
          scheduledAt: new Date(at.getTime() + 26 * 3600000),
        });
        await discover();
        const jobs = await db
          .collection('notification_reminders')
          .find({ kind: 'meetings', sourceId: String(id), state: 'pending' })
          .toArray();
        assert.equal(jobs.length, 2);
        h.clock.advance(25 * 3600000);
        const prefs = await db
            .collection('notification_preferences')
            .findOne({ _id: noticeKey(a.context.userId, a.context.workspaceId) }),
          repo = h.get(
            'modules/social/persistence/repositories/social.repository',
            'SocialRepository',
          );
        for (const job of jobs)
          assert.equal(
            await repo.read((session) =>
              reminders.current(job, prefs, a.context.identity.user.timezone, session),
            ),
            job.leadMinutes === 60,
          );
      },
    );
    await t.test(
      'restart expands only operational validators and preserves stored preferences and research',
      async () => {
        if (!input) {
          const p = await preferences.read(a.context.identity);
          input = {
            version: p.version,
            categories: p.categories,
            reminders: p.reminders,
            leadMinutes: p.leadMinutes,
            dailyHour: p.dailyHour,
            quietStart: p.quietStart,
            quietEnd: p.quietEnd,
            reminderSettings: defaultReminderSettings('UTC'),
          };
          await save();
          await db
            .collection('weekly_plans')
            .insertOne({ _id: planId, workspaceId: ws, weekId: week, tasks: [] });
        }
        const {
          noticeValidator,
        } = require('../../dist-auth/modules/notifications/persistence/models/notification.model');
        const legacy = noticeValidator('notification_preferences');
        delete legacy.$jsonSchema.properties.reminderSettings;
        delete legacy.$jsonSchema.properties.reminderChangedAt;
        await db.db.command({ collMod: 'notification_preferences', validator: legacy });
        const before = JSON.stringify(
          await db
            .collection('notification_preferences')
            .findOne({ _id: noticeKey(a.context.userId, a.context.workspaceId) }),
        );
        await h.app.close();
        const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
        restarted = await createAuthApplication(h.env, h.clock, false);
        await restarted.listen(0, '127.0.0.1');
        const { getConnectionToken } = require('@nestjs/mongoose');
        const c = restarted.get(getConnectionToken());
        assert.equal(
          JSON.stringify(
            await c
              .collection('notification_preferences')
              .findOne({ _id: noticeKey(a.context.userId, a.context.workspaceId) }),
          ),
          before,
        );
        assert.equal(await c.collection('weekly_plans').countDocuments({ _id: planId }), 1);
        const service = restarted.get(preferences.constructor);
        await service.save(a.context.identity, {
          ...input,
          reminderSettings: { ...input.reminderSettings, timezone: 'Asia/Kathmandu' },
        });
        assert.equal(
          (await service.read(a.context.identity)).reminderSettings.timezone,
          'Asia/Kathmandu',
        );
      },
    );
  },
);

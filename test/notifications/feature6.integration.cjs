const test = require('node:test'),
  assert = require('node:assert/strict');
const { Types } = require('mongoose'),
  { randomUUID, randomBytes, createECDH } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  defaultPreferences,
  noticeKey,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const {
  insertResearchNotice,
} = require('../../dist-auth/modules/notifications/business/services/research-notifications');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
test(
  'transactional research notices, durable reminders, ownership and mocked delivery',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness(false, undefined, { NOTIFICATIONS_EMAIL_ENABLED: 'true' });
    t.after(() => h.close());
    h.clock.instant = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z');
    const a = await h.actor('notifications-a@example.test'),
      b = await h.actor('notifications-b@example.test');
    const db = h.connection,
      workspaceId = new Types.ObjectId(a.context.workspaceId),
      userId = new Types.ObjectId(a.context.userId),
      now = h.clock.now();
    const today = now.toISOString().slice(0, 10),
      day = new Date(today + 'T12:00:00Z'),
      week = new Date(day.getTime() - day.getUTCDay() * 86400000).toISOString().slice(0, 10);
    const planId = new Types.ObjectId(),
      goalId = new Types.ObjectId(),
      manualId = new Types.ObjectId(),
      levelId = new Types.ObjectId(),
      checkpointIdentity = randomUUID();
    const task = {
      id: 'synthetic-task',
      date: today,
      title: 'Synthetic task',
      description: '',
      estimatedMinutes: 25,
      xpReward: 5,
      priority: 'medium',
      isOptional: false,
      deliverable: 'Synthetic notes',
      actualMinutes: 0,
      status: 'pending',
      completedAt: null,
      firstCompletedAt: null,
    };
    await db.collection('weekly_plans').insertOne({
      _id: planId,
      workspaceId,
      schemaVersion: 1,
      weekId: week,
      startDate: week,
      endDate: new Date(Date.parse(week) + 6 * 86400000).toISOString().slice(0, 10),
      title: 'Synthetic week',
      objectives: ['Synthetic objective'],
      objectiveDetails: [
        {
          id: 'objective',
          title: 'Synthetic objective',
          description: '',
          deliverable: '',
          goalId: String(manualId),
          validatedAt: null,
          firstValidatedAt: null,
        },
      ],
      tasks: [task],
      notes: '',
      createdAt: now,
      updatedAt: now,
    });
    for (const [_id, links] of [
      [goalId, [week + ':' + task.id]],
      [manualId, []],
    ])
      await db.collection('goals').insertOne({
        _id,
        workspaceId,
        title: 'Synthetic goal',
        description: '',
        type: 'research',
        scope: 'research',
        status: 'active',
        targetDate: today,
        relatedWeekId: null,
        relatedRoadmapLevel: null,
        completedAt: null,
        firstCompletedAt: null,
        linkedTaskIds: links,
        createdAt: now,
        updatedAt: now,
      });
    await db.collection('roadmap_levels').insertOne({
      _id: levelId,
      workspaceId,
      levelNumber: 0,
      year: null,
      title: 'Synthetic preparation',
      description: '',
      objectives: [],
      status: 'current',
      completedAt: null,
      checkpoints: [
        {
          id: 'checkpoint',
          checkpointIdentity,
          title: 'Synthetic checkpoint',
          mandatory: true,
          completed: false,
          validatedAt: null,
          firstValidatedAt: null,
          evidence: '',
          goalIds: [String(manualId)],
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
    for (let offset = 1; offset <= 6; offset++) {
      const at = new Date(now.getTime() - offset * 86400000);
      await db.collection('daily_activity').insertOne({
        workspaceId,
        userId,
        date: at.toISOString().slice(0, 10),
        taskCompletionCount: 1,
        firstActivityAt: at,
        lastActivityAt: at,
        events: [],
      });
    }
    const progress = h.get(
      'modules/weekly-plans/business/services/task-progress.service',
      'TaskProgressService',
    );
    const notices = h.get(
      'modules/notifications/business/services/notifications.service',
      'NotificationsService',
    );
    const reminders = h.get(
      'modules/notifications/business/services/reminders.service',
      'RemindersService',
    );
    const delivery = h.get(
      'modules/notifications/business/services/notification-delivery.service',
      'NotificationDeliveryService',
    );
    const prefs = defaultPreferences(a.context.userId, a.context.workspaceId);
    prefs.quietStart = prefs.quietEnd;
    prefs.dailyHour = 0;
    const { _id: _prefsId, userId: _u, workspaceId: _w, ...body } = prefs;
    await t.test(
      'default preferences are non-mutating; explicit save is versioned and private',
      async () => {
        const initial = ok(await a.client.request('/notifications/preferences'));
        assert.equal(initial.categories.email, undefined);
        assert.equal(initial.categories.readiness.email, false);
        assert.equal(await db.collection('notification_preferences').countDocuments({}), 0);
        ok(await a.client.request('/notifications/preferences', body));
        assert.equal((await a.client.request('/notifications/preferences', body)).status, 409);
        assert.equal(ok(await b.client.request('/notifications/preferences')).version, 0);
        assert.equal(
          (
            await a.client.request('/notifications/preferences', {
              ...body,
              version: 1,
              leadMinutes: 17,
            })
          ).status,
          400,
        );
      },
    );
    await t.test('abort rolls back research and all notification side effects', async () => {
      await assert.rejects(() =>
        h.writer.run(a.context, ['TASK_COMPLETE'], async (s) => {
          await db
            .collection('weekly_plans')
            .updateOne(
              { _id: planId },
              { $set: { 'tasks.0.status': 'completed' } },
              { session: s },
            );
          await insertResearchNotice(
            db,
            s,
            a.context,
            {
              key: 'aborted',
              category: 'milestones',
              title: 'Must not persist',
              description: '',
              route: '/app',
            },
            now,
          );
          throw Error('synthetic abort');
        }),
      );
      assert.equal(await db.collection('notifications').countDocuments({}), 0);
      assert.equal(
        (await db.collection('weekly_plans').findOne({ _id: planId })).tasks[0].status,
        'pending',
      );
    });
    let firstReady;
    await t.test(
      'concurrent task completion emits one readiness event and one XP transaction',
      async () => {
        await Promise.all([
          progress.change(String(planId), task.id, 'complete', 25, a.context),
          progress.change(String(planId), task.id, 'complete', 25, a.context),
        ]);
        const rows = await db.collection('notifications').find({ category: 'readiness' }).toArray();
        assert.equal(rows.length, 1);
        assert.equal(
          await db.collection('notifications').countDocuments({ sourceKey: 'streak:7' }),
          1,
        );
        assert.equal(
          await db.collection('notifications').countDocuments({ sourceKey: 'streak:3' }),
          0,
        );
        firstReady = rows[0];
        assert.equal(await db.collection('xp_transactions').countDocuments({ workspaceId }), 1);
        assert.equal((await notices.context(a.context.identity, firstReady._id)).obsolete, false);
        assert.equal(
          (await b.client.request('/notifications/' + firstReady._id + '/context')).status,
          404,
        );
      },
    );
    await t.test(
      'reopening obsoletes readiness; recompletion creates a new transition without duplicate XP',
      async () => {
        await progress.change(String(planId), task.id, 'reopen', undefined, a.context);
        assert.equal((await notices.context(a.context.identity, firstReady._id)).obsolete, true);
        await progress.change(String(planId), task.id, 'complete', 25, a.context);
        assert.equal(
          await db.collection('notifications').countDocuments({ category: 'readiness' }),
          2,
        );
        assert.equal((await notices.context(a.context.identity, firstReady._id)).obsolete, true);
        assert.equal(await db.collection('xp_transactions').countDocuments({ workspaceId }), 1);
      },
    );
    await t.test(
      'manual validation triggers checkpoint readiness and weekly milestone without automatic progression',
      async () => {
        ok(await a.client.request('/goals/' + manualId + '/complete', {}, { method: 'PATCH' }));
        assert.ok(
          await db.collection('notifications').findOne({ sourceKey: { $regex: '^checkpoint:' } }),
        );
        assert.ok(await db.collection('notifications').findOne({ sourceKey: 'week:' + week }));
        assert.equal(
          (await db.collection('roadmap_levels').findOne({ _id: levelId })).status,
          'current',
        );
        await h.writer.run(a.context, ['CHECKPOINT_VALIDATE'], (s) =>
          db
            .collection('roadmap_levels')
            .updateOne(
              { _id: levelId },
              { $set: { 'checkpoints.0.completed': true, 'checkpoints.0.validatedAt': now } },
              { session: s },
            ),
        );
        assert.ok(
          await db.collection('notifications').findOne({ sourceKey: 'level:' + levelId + ':1' }),
        );
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ sourceKey: { $regex: '^checkpoint-validated:' } }),
          1,
        );
        await h.writer.run(a.context, ['ROADMAP_UPDATE'], (s) =>
          db
            .collection('roadmap_levels')
            .updateOne(
              { _id: levelId },
              { $set: { status: 'completed', completedAt: now } },
              { session: s },
            ),
        );
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ sourceKey: 'level-completed:' + levelId }),
          1,
        );
      },
    );
    await t.test(
      'conditional presentation claims deduplicate across tabs and exclude historical notices',
      async () => {
        const row = await db.collection('notifications').findOne({ category: 'milestones' }),
          since = new Date(now.getTime() - 1000).toISOString();
        const claims = await Promise.all([
          notices.claimPresentations(a.context.identity, [row._id], since),
          notices.claimPresentations(a.context.identity, [row._id], since),
        ]);
        assert.equal(
          claims.reduce((n, r) => n + r.items.length, 0),
          1,
        );
        assert.equal(
          (await notices.claimPresentations(b.context.identity, [row._id], since)).items.length,
          0,
        );
        assert.equal(
          (
            await notices.claimPresentations(
              a.context.identity,
              [firstReady._id],
              new Date(now.getTime() + 1).toISOString(),
            )
          ).items.length,
          0,
        );
        const page = ok(
          await a.client.request('/notifications?category=milestones&page=1&pageSize=1'),
        );
        assert.equal(page.items.length, 1);
        assert.ok(page.pagination.total >= 2);
        assert.equal(page.items[0].recipient, undefined);
      },
    );
    await t.test(
      'rotating reminder discovery, expired-lease recovery, current-source validation and idempotent drain',
      async () => {
        await db
          .collection('weekly_plans')
          .updateOne({ _id: planId }, { $set: { 'tasks.0.status': 'pending' } });
        await db
          .collection('notification_preferences')
          .updateOne(
            { _id: noticeKey(a.context.userId, a.context.workspaceId) },
            { $set: { 'reminderSettings.rules.tasks.time': '12:01' } },
          );
        h.clock.advance(60000);
        await reminders.discover();
        const pending = await db
          .collection('notification_reminders')
          .findOne({ kind: 'tasks', userId: a.context.userId });
        assert.ok(pending);
        await db.collection('notification_reminders').updateOne(
          { _id: pending._id },
          {
            $set: {
              state: 'processing',
              leaseToken: randomUUID(),
              leaseUntil: new Date(now.getTime() - 1),
            },
          },
        );
        const restarted = new reminders.constructor(
          h.get('modules/social/persistence/repositories/social.repository', 'SocialRepository'),
          h.get(
            'modules/workspaces/persistence/repositories/workspaces.repository',
            'WorkspacesRepository',
          ),
        );
        await restarted.drain();
        await restarted.drain();
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ sourceKey: 'reminder:' + pending._id }),
          1,
        );
        await db
          .collection('weekly_plans')
          .updateOne({ _id: planId }, { $set: { 'tasks.0.status': 'completed' } });
        const reminder = await db
          .collection('notifications')
          .findOne({ sourceKey: 'reminder:' + pending._id });
        assert.equal(await notices.researchCurrent(a.context.identity, reminder), false);
        const stale = {
          ...pending,
          _id: noticeKey('expired'),
          state: 'pending',
          dueAt: new Date(now.getTime() - 60000),
          expiresAt: new Date(now.getTime() - 1),
          leaseUntil: null,
          leaseToken: null,
        };
        await db.collection('notification_reminders').insertOne(stale);
        await restarted.drain();
        assert.equal(
          (await db.collection('notification_reminders').findOne({ _id: stale._id })).state,
          'obsolete',
        );
      },
    );
    await t.test(
      'email opt-in reuses the leased outbox and defers without consuming a retry',
      async () => {
        const preferences = await db
          .collection('notification_preferences')
          .findOne({ _id: noticeKey(a.context.userId, a.context.workspaceId) });
        await db
          .collection('notification_preferences')
          .updateOne({ _id: preferences._id }, { $set: { 'categories.milestones.email': true } });
        await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
          insertResearchNotice(
            db,
            s,
            a.context,
            {
              key: 'email-fixture',
              category: 'milestones',
              title: 'Synthetic delivery',
              description: 'No real research',
              route: '/app/notifications',
            },
            now,
            false,
            true,
          ),
        );
        const job = await db.collection('notification_outbox').findOne({
          notificationId: noticeKey(a.context.userId, a.context.workspaceId, 'email-fixture'),
        });
        assert.ok(job);
        const {
          EmailDeferred,
        } = require('../../dist-auth/modules/email/business/services/email-budget.service');
        const original = delivery.delivery;
        delivery.delivery = {
          send: async () => {
            throw new EmailDeferred(new Date(h.clock.now().getTime() + 1000));
          },
        };
        await delivery.drain();
        const deferred = await db.collection('notification_outbox').findOne({ _id: job._id });
        assert.equal(deferred.state, 'pending');
        assert.equal(deferred.attempts, 0);
        let sends = 0;
        delivery.delivery = {
          send: async (_message, options) => {
            sends++;
            assert.equal(options.priority, 'normal');
            assert.match(options.idempotencyKey, /^phdq-social-/);
            return { providerId: 'mock-provider' };
          },
        };
        h.clock.advance(1001);
        await delivery.drain();
        await delivery.drain();
        assert.equal(sends, 1);
        assert.equal(
          (await db.collection('notification_outbox').findOne({ _id: job._id })).state,
          'delivered',
        );
        delivery.delivery = original;
        await db
          .collection('notification_preferences')
          .updateOne({ _id: preferences._id }, { $set: { 'categories.milestones.email': false } });
      },
    );
    await t.test(
      'Web Push device enrollment is authenticated, scoped, bounded and never sends live traffic',
      async () => {
        const settings = h.get('auth/auth-settings', 'AuthSettings');
        settings.value.notifications.pushEnabled = true;
        const point = createECDH('prime256v1');
        point.generateKeys();
        const subscription = {
          deviceId: randomUUID(),
          endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-' + randomUUID(),
          p256dh: point.getPublicKey().toString('base64url'),
          auth: randomBytes(16).toString('base64url'),
        };
        ok(await a.client.request('/notifications/push/subscribe', subscription));
        assert.equal(
          (await b.client.request('/notifications/push/subscribe', subscription)).status,
          409,
        );
        assert.equal(
          (
            await a.client.request('/notifications/push/subscribe', {
              ...subscription,
              endpoint: 'https://127.0.0.1/x',
            })
          ).status,
          400,
        );
        for (let i = 1; i < 5; i++)
          ok(
            await a.client.request('/notifications/push/subscribe', {
              ...subscription,
              deviceId: randomUUID(),
              endpoint: subscription.endpoint + '-' + i,
            }),
          );
        assert.equal(
          (
            await a.client.request('/notifications/push/subscribe', {
              ...subscription,
              deviceId: randomUUID(),
              endpoint: subscription.endpoint + '-overflow',
            })
          ).status,
          400,
        );
        ok(
          await b.client.request('/notifications/push/unsubscribe', {
            deviceId: subscription.deviceId,
          }),
        );
        assert.equal(
          await db
            .collection('notification_push_subscriptions')
            .countDocuments({ userId: a.context.userId }),
          5,
        );
        const push = h.get(
          'modules/notifications/business/services/push-delivery.service',
          'PushDeliveryService',
        );
        let sent = 0;
        push.send = async (_s, payload) => {
          sent++;
          assert.ok(payload.length < 1024);
          assert.equal(JSON.parse(payload).body, 'You have a research update.');
          return { statusCode: 201 };
        };
        const row = await db.collection('notifications').findOne({ category: 'milestones' });
        await push.deliver(row);
        assert.equal(sent, 5);
        await db
          .collection('auth_sessions')
          .updateOne(
            { _id: new Types.ObjectId(a.context.identity.sessionId) },
            { $set: { revokedAt: now } },
          );
        await push.deliver(row);
        assert.equal(sent, 5);
        assert.equal(
          await db
            .collection('notification_push_subscriptions')
            .countDocuments({ userId: a.context.userId }),
          0,
        );
        settings.value.notifications.pushEnabled = false;
      },
    );
  },
);

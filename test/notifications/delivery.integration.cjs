const test = require('node:test'),
  assert = require('node:assert/strict');
const { Types } = require('mongoose'),
  { randomUUID, randomBytes, createECDH } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  defaultPreferences,
  noticeKey,
  currentDate,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const {
  insertResearchNotice,
} = require('../../dist-auth/modules/notifications/business/services/research-notifications');
const {
  RESTORE_CONFIRMATION,
} = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
test('delivery and compatibility guard cases', { timeout: 180000 }, async (t) => {
  const h = await coreHarness(false, undefined, { NOTIFICATIONS_EMAIL_ENABLED: 'true' });
  let restarted;
  t.after(async () => {
    if (restarted) await restarted.close();
    await h.close();
  });
  h.clock.instant = Date.parse(new Date().toISOString().slice(0, 10) + 'T12:00:00Z') - 86400000;
  const a = await h.actor('delivery-a@example.test'),
    b = await h.actor('delivery-b@example.test'),
    db = h.connection;
  ok(await a.client.request('/research/initialization/empty', {}));
  const backup = h.get('modules/backup/business/services/backup.service', 'BackupService'),
    file = await backup.export(a.context);
  const repo = h.get(
      'modules/social/persistence/repositories/social.repository',
      'SocialRepository',
    ),
    memberships = h.get(
      'modules/workspaces/persistence/repositories/workspaces.repository',
      'WorkspacesRepository',
    );
  const Reminder = h.get(
    'modules/notifications/business/services/reminders.service',
    'RemindersService',
  ).constructor;
  const reminders = () =>
    new Reminder(repo, memberships, h.get('auth/auth-settings', 'AuthSettings'));
  const delivery = h.get(
    'modules/notifications/business/services/notification-delivery.service',
    'NotificationDeliveryService',
  );
  const notices = h.get(
    'modules/notifications/business/services/notifications.service',
    'NotificationsService',
  );
  const preferences = defaultPreferences(a.context.userId, a.context.workspaceId);
  preferences.quietStart = preferences.quietEnd;
  preferences.dailyHour = 0;
  await db.collection('notification_preferences').insertOne({ ...preferences, version: 1 });
  const emit = async (key) =>
    h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
      insertResearchNotice(
        db,
        s,
        a.context,
        {
          key,
          category: 'milestones',
          title: 'Synthetic delivery',
          description: 'No private research',
          route: '/app/notifications',
        },
        h.clock.now(),
        h.get('auth/auth-settings', 'AuthSettings').value.notifications.pushEnabled,
        h.get('auth/auth-settings', 'AuthSettings').value.notifications.emailEnabled,
      ),
    );
  await t.test('legacy social records retain visibility, context and guarded actions', async () => {
    const key = noticeKey(a.context.userId, b.context.userId),
      at = h.clock.now(),
      id = noticeKey('legacy', key);
    await db.collection('friendships').insertOne({
      _id: key,
      users: [a.context.userId, b.context.userId],
      requester: b.context.userId,
      recipient: a.context.userId,
      status: 'pending',
      version: 1,
      createdAt: at,
      updatedAt: at,
      cooldownUntil: null,
      acceptedAt: null,
    });
    await db.collection('notifications').insertOne({
      _id: id,
      recipient: a.context.userId,
      actor: b.context.userId,
      type: 'friend-request',
      reference: key,
      version: 1,
      title: 'Legacy invitation',
      createdAt: at,
      readAt: null,
    });
    const page = ok(await a.client.request('/notifications?category=social'));
    assert.ok(page.items.some((r) => r._id === id));
    assert.deepEqual((await notices.context(a.context.identity, id)).actions, [
      'accept',
      'decline',
    ]);
    ok(
      await a.client.request('/notifications/' + id + '/action', { version: 1, action: 'accept' }),
    );
    assert.equal((await db.collection('friendships').findOne({ _id: key })).status, 'accepted');
    assert.equal((await notices.context(a.context.identity, id)).actions.length, 0);
    assert.equal(await db.collection('notification_outbox').countDocuments({}), 0);
  });
  await t.test(
    'victory preferences preserve durable claims and opt-in social delivery',
    async () => {
      const at = h.clock.now(),
        id = noticeKey('victory-preferences'),
        reference = randomUUID();
      await db.collection('notifications').insertOne({
        _id: id,
        recipient: a.context.userId,
        actor: b.context.userId,
        type: 'competition-completed',
        reference,
        version: 1,
        title: 'Synthetic victory',
        victory: {
          competitionName: 'Synthetic',
          metric: 'xp',
          target: 1,
          shared: false,
          achievedAt: at,
        },
        createdAt: at,
        readAt: null,
      });
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.social.inApp': false } });
      assert.deepEqual(
        (await notices.claimVictories(a.context.identity, at.toISOString())).items,
        [],
      );
      assert.equal(
        (await db.collection('notifications').findOne({ _id: id })).celebratedAt,
        undefined,
      );
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.social.inApp': true } });
      const claimed = await notices.claimVictories(a.context.identity, at.toISOString());
      assert.equal(claimed.items.length, 1);
      assert.equal(claimed.items[0].toast, true);
      assert.equal(claimed.items[0].desktop, false);
      assert.equal(
        (await notices.claimVictories(a.context.identity, at.toISOString())).items.length,
        0,
      );
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.social.email': true } });
      const friendship = await db.collection('friendships').findOne({ users: a.context.userId });
      await repo.write(a.context.identity, (s) =>
        notices.emit(
          s,
          a.context.userId,
          b.context.userId,
          'friend-accepted',
          friendship._id,
          friendship.version,
          'Accepted',
        ),
      );
      const row = await db
        .collection('notifications')
        .findOne({ type: 'friend-accepted', recipient: a.context.userId });
      assert.equal(await delivery.current(row), true);
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.social.email': false } });
    },
  );
  await t.test(
    'due claims are capped at ten and concurrent workers do not process the same expired job',
    async () => {
      const at = h.clock.now(),
        rows = Array.from({ length: 12 }, (_, i) => ({
          _id: noticeKey('expired-cap', String(i)),
          userId: a.context.userId,
          workspaceId: a.context.workspaceId,
          kind: 'goals',
          sourceId: String(new Types.ObjectId()),
          sourceVersion: 'synthetic',
          title: 'Expired',
          route: '/app/goals',
          dueAt: new Date(at.getTime() - 10000),
          expiresAt: new Date(at.getTime() - 1000),
          state: 'pending',
          leaseUntil: null,
          leaseToken: null,
        }));
      await db.collection('notification_reminders').insertMany(rows);
      assert.equal((await reminders().drain()).handled, 10);
      const results = await Promise.all([reminders().drain(), reminders().drain()]);
      assert.equal(
        results.reduce((n, r) => n + r.handled, 0),
        2,
      );
      assert.equal(
        await db.collection('notification_reminders').countDocuments({ state: 'obsolete' }),
        12,
      );
    },
  );
  await t.test(
    'rescheduling invalidates queued meeting work; quiet hours postpone without a notification',
    async () => {
      const id = new Types.ObjectId(),
        at = h.clock.now(),
        timezone = a.context.identity.user.timezone;
      await db.collection('supervisor_meetings').insertOne({
        _id: id,
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        status: 'scheduled',
        archivedAt: null,
        scheduledAt: new Date(at.getTime() + 30 * 60000),
        title: 'Synthetic meeting',
      });
      await reminders().discover();
      const first = await db
        .collection('notification_reminders')
        .findOne({ kind: 'meetings', sourceId: String(id) });
      assert.ok(first);
      await db
        .collection('supervisor_meetings')
        .updateOne({ _id: id }, { $set: { scheduledAt: new Date(at.getTime() + 3 * 3600000) } });
      assert.equal(
        await repo.read((s) => reminders().current(first, preferences, timezone, s)),
        false,
      );
      await reminders().drain();
      assert.equal(
        (await db.collection('notification_reminders').findOne({ _id: first._id })).state,
        'obsolete',
      );
      await reminders().discover();
      assert.equal(
        await db
          .collection('notification_reminders')
          .countDocuments({ kind: 'meetings', sourceId: String(id) }),
        2,
      );
      await db
        .collection('supervisor_meetings')
        .updateOne({ _id: id }, { $set: { scheduledAt: new Date(at.getTime() + 25 * 60000) } });
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { quietStart: 0, quietEnd: 23 } });
      await reminders().discover();
      const quiet = await db
        .collection('notification_reminders')
        .findOne({ kind: 'meetings', state: 'pending', dueAt: { $lte: at } });
      assert.ok(quiet);
      await reminders().drain();
      const deferred = await db.collection('notification_reminders').findOne({ _id: quiet._id });
      assert.equal(deferred.state, 'pending');
      assert.ok(deferred.dueAt > at);
      assert.equal(
        await db.collection('notifications').countDocuments({ sourceKey: 'reminder:' + quiet._id }),
        0,
      );
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { quietStart: 8, quietEnd: 8 } });
    },
  );
  await t.test(
    'weekly review completion is explicitly unsupported rather than inferred',
    async () => {
      const id = new Types.ObjectId();
      await db.collection('weekly_plans').insertOne({
        _id: id,
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        weekId: '2026-01-04',
        tasks: [],
        objectiveDetails: [],
      });
      await reminders().discover();
      await reminders().discover();
      assert.equal(
        await db.collection('notification_reminders').countDocuments({ kind: 'weekly' }),
        0,
      );
      await db.collection('weekly_plans').deleteOne({ _id: id });
    },
  );
  await t.test(
    'manual weekly objective validation celebrates without rewarding deletion',
    async () => {
      const id = new Types.ObjectId(),
        workspaceId = new Types.ObjectId(a.context.workspaceId),
        weekId = '2026-01-04';
      await db.collection('weekly_plans').insertOne({
        _id: id,
        workspaceId,
        weekId,
        title: 'Synthetic week',
        tasks: [],
        objectiveDetails: [
          { id: 'one', goalId: null, validatedAt: h.clock.now() },
          { id: 'two', goalId: null, validatedAt: null },
        ],
      });
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        db
          .collection('weekly_plans')
          .updateOne(
            { _id: id },
            { $set: { 'objectiveDetails.1.validatedAt': h.clock.now() } },
            { session: s },
          ),
      );
      assert.equal(
        await db.collection('notifications').countDocuments({ sourceKey: 'week:' + weekId }),
        1,
      );
      const deletedWeek = '2026-01-11',
        deleted = new Types.ObjectId();
      await db.collection('weekly_plans').insertOne({
        _id: deleted,
        workspaceId,
        weekId: deletedWeek,
        title: 'Deleted objective',
        tasks: [],
        objectiveDetails: [
          { id: 'one', goalId: null, validatedAt: h.clock.now() },
          { id: 'two', goalId: null, validatedAt: null },
        ],
      });
      await h.writer.run(a.context, ['PLAN_UPDATE'], (s) =>
        db
          .collection('weekly_plans')
          .updateOne(
            { _id: deleted },
            { $pull: { objectiveDetails: { id: 'two' } } },
            { session: s },
          ),
      );
      assert.equal(
        await db.collection('notifications').countDocuments({ sourceKey: 'week:' + deletedWeek }),
        0,
      );
    },
  );
  await t.test(
    'optional checkpoint readiness remains available in a historically completed level',
    async () => {
      const goalId = new Types.ObjectId(),
        levelId = new Types.ObjectId(),
        cid = randomUUID(),
        at = h.clock.now(),
        workspaceId = new Types.ObjectId(a.context.workspaceId);
      await db.collection('goals').insertOne({
        _id: goalId,
        workspaceId,
        title: 'Historical optional work',
        status: 'active',
        linkedTaskIds: [],
        completedAt: null,
        firstCompletedAt: null,
      });
      await db.collection('roadmap_levels').insertOne({
        _id: levelId,
        workspaceId,
        levelNumber: 0,
        title: 'Historical preparation',
        status: 'completed',
        completedAt: at,
        checkpoints: [
          { id: 'required', mandatory: true, completed: true, goalIds: [] },
          {
            id: 'optional',
            checkpointIdentity: cid,
            title: 'Optional checkpoint',
            mandatory: false,
            completed: false,
            goalIds: [String(goalId)],
          },
        ],
      });
      await h.writer.run(a.context, ['GOAL_VALIDATE'], (s) =>
        db
          .collection('goals')
          .updateOne(
            { _id: goalId },
            { $set: { status: 'completed', completedAt: at } },
            { session: s },
          ),
      );
      assert.ok(
        await db
          .collection('notifications')
          .findOne({ sourceKey: 'checkpoint:' + levelId + ':' + cid + ':1' }),
      );
      assert.equal(
        (await db.collection('roadmap_levels').findOne({ _id: levelId })).status,
        'completed',
      );
      assert.equal(
        await db
          .collection('notifications')
          .countDocuments({ sourceKey: { $regex: '^level:' + levelId + ':' } }),
        0,
      );
    },
  );
  await t.test(
    'research backups exclude operational capabilities and restore invalidates pending work atomically',
    async () => {
      assert.equal(JSON.stringify(file).includes('notification_push_subscriptions'), false);
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.readiness.email': true } });
      await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
        insertResearchNotice(
          db,
          s,
          a.context,
          {
            key: 'goal:synthetic:1',
            category: 'readiness',
            title: 'Old prompt',
            description: '',
            route: '/app/goals',
          },
          h.clock.now(),
          false,
          true,
        ),
      );
      const preview = await backup.preview(file, a.context);
      await backup.restore(
        {
          backup: file,
          confirmation: RESTORE_CONFIRMATION,
          revision: preview.revision,
          digest: preview.digest,
        },
        a.context,
      );
      assert.equal(
        await db.collection('notification_reminders').countDocuments({
          workspaceId: a.context.workspaceId,
          state: { $in: ['pending', 'processing'] },
        }),
        0,
      );
      assert.equal(
        await db.collection('notification_outbox').countDocuments({
          workspaceId: a.context.workspaceId,
          state: { $in: ['pending', 'processing'] },
        }),
        0,
      );
      assert.ok(
        (await db.collection('notifications').findOne({ sourceKey: 'goal:synthetic:1' }))
          .obsoleteAt,
      );
      assert.equal(
        (await db.collection('notification_preferences').findOne({ _id: preferences._id })).version,
        1,
      );
      const exported = await backup.export(a.context);
      assert.deepEqual(Object.keys(exported).sort(), Object.keys(file).sort());
    },
  );
  await t.test(
    'partial push successes have durable receipts and share provider cooldown without duplicate sends',
    async () => {
      const settings = h.get('auth/auth-settings', 'AuthSettings');
      settings.value.notifications.pushEnabled = true;
      await db
        .collection('notification_preferences')
        .updateOne({ _id: preferences._id }, { $set: { 'categories.milestones.push': true } });
      const point = createECDH('prime256v1');
      point.generateKeys();
      const base = {
        p256dh: point.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      };
      for (const suffix of ['a', 'b'])
        ok(
          await a.client.request('/notifications/push/subscribe', {
            ...base,
            deviceId: randomUUID(),
            endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-' + suffix,
          }),
        );
      const push = h.get(
          'modules/notifications/business/services/push-delivery.service',
          'PushDeliveryService',
        ),
        calls = { a: 0, b: 0 };
      push.send = async (subscription) => {
        const id = subscription.endpoint.endsWith('-a') ? 'a' : 'b';
        calls[id]++;
        if (calls.a + calls.b === 2)
          throw Object.assign(Error('synthetic throttling'), {
            statusCode: 429,
            headers: { 'retry-after': '120' },
          });
        return { statusCode: 201 };
      };
      await emit('push-partial');
      await delivery.drain();
      const job = await db.collection('notification_outbox').findOne({
        notificationId: noticeKey(a.context.userId, a.context.workspaceId, 'push-partial'),
      });
      assert.equal(job.state, 'pending');
      assert.equal(job.pushDelivered?.length, 1, JSON.stringify({ job, calls }));
      assert.deepEqual(calls, { a: 1, b: 1 });
      await delivery.drain();
      assert.deepEqual(calls, { a: 1, b: 1 });
      h.clock.advance(120001);
      await delivery.drain();
      assert.deepEqual(Object.values(calls).sort(), [1, 2]);
      assert.equal(
        (await db.collection('notification_outbox').findOne({ _id: job._id })).state,
        'delivered',
      );
    },
  );
  await t.test(
    'ambiguous push delivery fails safely without retry; revoked endpoints are removed',
    async () => {
      const push = h.get(
        'modules/notifications/business/services/push-delivery.service',
        'PushDeliveryService',
      );
      let sent = 0;
      push.send = async () => {
        sent++;
        throw Error('synthetic network failure with private endpoint');
      };
      await emit('push-ambiguous');
      await delivery.drain();
      await delivery.drain();
      assert.equal(sent, 1);
      const job = await db.collection('notification_outbox').findOne({
        notificationId: noticeKey(a.context.userId, a.context.workspaceId, 'push-ambiguous'),
      });
      assert.equal(job.state, 'failed');
      assert.equal(job.diagnostic, 'push-delivery-unconfirmed-no-retry');
      push.send = async () => {
        throw Object.assign(Error('gone'), { statusCode: 410 });
      };
      await emit('push-gone');
      await delivery.drain();
      assert.equal(
        await db
          .collection('notification_push_subscriptions')
          .countDocuments({ userId: a.context.userId }),
        0,
      );
    },
  );
  await t.test(
    'streak risk respects authoritative qualifying days and never changes activity',
    async () => {
      const at = h.clock.now(),
        timezone = a.context.identity.user.timezone,
        today = currentDate(at, timezone),
        yesterday = currentDate(new Date(at.getTime() - 86400000), timezone);
      await db.collection('daily_activity').insertOne({
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        userId: new Types.ObjectId(a.context.userId),
        date: yesterday,
        taskCompletionCount: 1,
        events: [],
        firstActivityAt: at,
        lastActivityAt: at,
      });
      await db.collection('daily_activity').insertOne({
        workspaceId: new Types.ObjectId(a.context.workspaceId),
        userId: new Types.ObjectId(a.context.userId),
        date: today,
        taskCompletionCount: 0,
        events: [],
        firstActivityAt: at,
        lastActivityAt: at,
      });
      await reminders().discover();
      const risk = await db
        .collection('notification_reminders')
        .findOne({ kind: 'streak', sourceId: today, userId: a.context.userId });
      assert.ok(risk);
      await db
        .collection('daily_activity')
        .updateOne(
          { workspaceId: new Types.ObjectId(a.context.workspaceId), date: today },
          { $set: { taskCompletionCount: 1 } },
        );
      h.clock.instant = Date.parse(today + 'T21:00:00Z');
      const before = await db.collection('daily_activity').countDocuments({});
      await reminders().drain();
      assert.equal(await db.collection('daily_activity').countDocuments({}), before);
      assert.equal(
        (await db.collection('notification_reminders').findOne({ _id: risk._id })).state,
        'obsolete',
      );
    },
  );
  await t.test(
    'a full authenticated restart accepts only declared operational collections and retains history',
    async () => {
      const { createAuthApplication } = require('../../dist-auth/auth/auth-application'),
        { getConnectionToken } = require('@nestjs/mongoose');
      const count = await db.collection('notifications').countDocuments({});
      await h.app.close();
      restarted = await createAuthApplication(h.env, h.clock, false);
      await restarted.listen(0, '127.0.0.1');
      const connection = restarted.get(getConnectionToken());
      assert.equal(await connection.collection('notifications').countDocuments({}), count);
      assert.equal(await connection.collection('notification_preferences').countDocuments({}), 1);
      assert.equal(
        restarted.get(require('../../dist-auth/auth/auth-settings').AuthSettings).value
          .notifications.pushEnabled,
        false,
      );
    },
  );
});

const test = require('node:test'),
  assert = require('node:assert/strict'),
  { Types } = require('mongoose'),
  { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  defaultReminderSettings,
  noticeKey,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
test('disabled Push preserves legacy preferences but creates no subscriptions, jobs, dispatch or push-only reminders', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('deferred-push-a@example.test'),
    b = await h.actor('deferred-push-b@example.test');
  const db = h.connection,
    settings = h.get('auth/auth-settings', 'AuthSettings');
  assert.equal(settings.value.notifications.pushEnabled, false);
  for (const actor of [a, b]) {
    const p = ok(await actor.client.request('/notifications/preferences'));
    const body = Object.fromEntries(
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
      ].map((k) => [k, p[k]]),
    );
    for (const value of Object.values(body.categories)) value.push = true;
    ok(await actor.client.request('/notifications/preferences', body));
  }
  const notices = h.get(
    'modules/notifications/business/services/notifications.service',
    'NotificationsService',
  );
  const repo = h.get(
    'modules/social/persistence/repositories/social.repository',
    'SocialRepository',
  );
  await repo.write(a.context.identity, (s) =>
    notices.emit(
      s,
      b.context.userId,
      a.context.userId,
      'friend-request',
      'synthetic',
      1,
      'Synthetic',
    ),
  );
  const {
    insertResearchNotice,
  } = require('../../dist-auth/modules/notifications/business/services/research-notifications');
  await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
    insertResearchNotice(
      db,
      s,
      a.context,
      {
        key: 'disabled-push',
        category: 'milestones',
        title: 'Synthetic',
        description: 'Synthetic',
        route: '/app/notifications',
      },
      h.clock.now(),
      false,
    ),
  );
  assert.equal(await db.collection('notification_outbox').countDocuments({ channel: 'push' }), 0);
  const denied = await a.client.request('/notifications/push/subscribe', {
    deviceId: randomUUID(),
    endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic',
    p256dh: 'A'.repeat(87),
    auth: 'A'.repeat(22),
  });
  assert.equal(denied.status, 400);
  assert.equal(await db.collection('notification_push_subscriptions').countDocuments({}), 0);
  const saved = ok(await a.client.request('/notifications/preferences'));
  assert.equal(saved.categories.milestones.push, true);
  assert.deepEqual(saved.pushConnectedDeviceIds, []);
  assert.equal(saved.vapidPublicKey, null);
  await db.collection('notification_outbox').insertOne({
    _id: 'legacy-push',
    notificationId: 'old',
    channel: 'push',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: h.clock.now(),
    leaseUntil: null,
    leaseToken: null,
    createdAt: h.clock.now(),
    deliveredAt: null,
  });
  let providerCalls = 0;
  h.get(
    'modules/notifications/business/services/push-delivery.service',
    'PushDeliveryService',
  ).deliver = async () => {
    providerCalls++;
  };
  await h
    .get(
      'modules/notifications/business/services/notification-delivery.service',
      'NotificationDeliveryService',
    )
    .drain();
  assert.equal(providerCalls, 0);
  assert.equal(
    (await db.collection('notification_outbox').findOne({ _id: 'legacy-push' })).attempts,
    0,
  );
  const p = ok(await a.client.request('/notifications/preferences'));
  for (const value of Object.values(p.categories)) {
    value.inApp = false;
    value.desktop = false;
    value.email = false;
    value.push = true;
  }
  const body = Object.fromEntries(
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
    ].map((k) => [k, p[k]]),
  );
  ok(await a.client.request('/notifications/preferences', body));
  await db.collection('weekly_plans').insertOne({
    _id: new Types.ObjectId(),
    workspaceId: new Types.ObjectId(a.context.workspaceId),
    weekId: 'synthetic',
    tasks: [{ id: 'one', date: h.clock.now().toISOString().slice(0, 10), status: 'pending' }],
  });
  const reminders = h.get(
    'modules/notifications/business/services/reminders.service',
    'RemindersService',
  );
  await reminders.discover();
  await reminders.discover();
  assert.equal(
    await db.collection('notification_reminders').countDocuments({ userId: a.context.userId }),
    0,
  );
});
test('reminder audio persists independently, resets only with reminders and receives authoritative quiet metadata', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const date = h.clock.now().toISOString().slice(0, 10);
  h.clock.instant = Date.parse(date + 'T10:00:00Z');
  const a = await h.actor('reminder-audio@example.test');
  let p = ok(await a.client.request('/notifications/preferences'));
  assert.deepEqual(p.reminderSound, { enabled: true, style: 'soft-bell', volume: 50 });
  const body = {
    version: p.version,
    categories: p.categories,
    reminders: p.reminders,
    leadMinutes: p.leadMinutes,
    dailyHour: p.dailyHour,
    quietStart: p.quietStart,
    quietEnd: p.quietEnd,
    reminderSettings: defaultReminderSettings('UTC'),
    reminderSound: { enabled: true, style: 'attention', volume: 37 },
    celebrations: { soundEnabled: true, style: 'triumph', volume: 23, confettiEnabled: false },
  };
  body.reminderSettings.quietEnabled = false;
  body.reminderSettings.rules.tasks.time = '18:00';
  ok(await a.client.request('/notifications/preferences', body));
  p = ok(await a.client.request('/notifications/preferences'));
  assert.deepEqual(p.reminderSound, body.reminderSound);
  const {
    reminderPolicyVersion,
  } = require('../../dist-auth/modules/notifications/business/services/notification-policy');
  assert.equal(
    reminderPolicyVersion(p, 'tasks', 'UTC'),
    reminderPolicyVersion(
      { ...p, reminderSound: { enabled: false, style: 'soft-bell', volume: 0 } },
      'tasks',
      'UTC',
    ),
  );
  assert.equal(
    (
      await a.client.request('/notifications/preferences', {
        ...body,
        version: p.version,
        reminderSound: { enabled: true, style: 'invalid', volume: 101 },
      })
    ).status,
    400,
  );
  p = ok(
    await a.client.request('/notifications/preferences/reset', {
      version: p.version,
      scope: 'notifications',
    }),
  );
  assert.deepEqual(p.reminderSound, body.reminderSound);
  p = ok(
    await a.client.request('/notifications/preferences/reset', {
      version: p.version,
      scope: 'reminders',
      timezone: 'UTC',
    }),
  );
  assert.deepEqual(p.reminderSound, { enabled: true, style: 'soft-bell', volume: 50 });
  assert.equal(p.celebrations.volume, 60);
  body.version = p.version;
  body.celebrations = p.celebrations;
  body.reminderSound = p.reminderSound;
  ok(await a.client.request('/notifications/preferences', body));
  await h.connection.collection('weekly_plans').insertOne({
    _id: new Types.ObjectId(),
    workspaceId: new Types.ObjectId(a.context.workspaceId),
    weekId: date,
    tasks: [{ id: 'one', date, status: 'pending' }],
  });
  const r = h.get('modules/notifications/business/services/reminders.service', 'RemindersService');
  await r.discover();
  await r.discover();
  h.clock.instant = Date.parse(date + 'T18:00:00Z');
  await r.drain();
  const row = await h.connection.collection('notifications').findOne({ reminderKind: 'tasks' });
  assert.ok(row);
  p = ok(await a.client.request('/notifications/preferences'));
  body.version = p.version;
  body.reminderSettings.quietEnabled = true;
  body.reminderSettings.quietStart = '22:00';
  body.reminderSettings.quietEnd = '08:00';
  ok(await a.client.request('/notifications/preferences', body));
  h.clock.instant = Date.parse(date + 'T22:10:00Z');
  const claimed = ok(
    await a.client.request('/notifications/presentations/claim', {
      ids: [row._id],
      since: date + 'T10:00:00Z',
    }),
  );
  assert.equal(claimed.items.length, 1);
  assert.equal(claimed.items[0].reminderKind, 'tasks');
  assert.equal(claimed.items[0].reminderSoundAllowed, false);
  assert.equal(
    ok(
      await a.client.request('/notifications/presentations/claim', {
        ids: [row._id],
        since: date + 'T10:00:00Z',
      }),
    ).items.length,
    0,
  );
});
test(
  'owner correction transaction, origin, history and reset contracts',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('corrected-a@example.test'),
      b = await h.actor('corrected-b@example.test'),
      db = h.connection,
      now = h.clock.now(),
      zone = a.context.identity.user.timezone;
    const tab = randomUUID(),
      otherTab = randomUUID(),
      headers = { 'X-PhDQ-Presentation-Tab': tab },
      otherHeaders = { 'X-PhDQ-Presentation-Tab': otherTab },
      ctx = { ...a.context, identity: { ...a.context.identity, presentationTab: tab } },
      ws = new Types.ObjectId(ctx.workspaceId),
      goal = new Types.ObjectId(),
      level = new Types.ObjectId(),
      plan = new Types.ObjectId(),
      checkpoint = randomUUID(),
      date = now.toISOString().slice(0, 10),
      week = new Date(Date.parse(date) - new Date(date + 'T12:00Z').getUTCDay() * 86400000)
        .toISOString()
        .slice(0, 10);
    const task = {
      id: 'origin-task',
      date,
      title: 'Origin task',
      description: '',
      estimatedMinutes: 25,
      xpReward: 5,
      priority: 'medium',
      isOptional: false,
      deliverable: 'Synthetic',
      actualMinutes: 0,
      status: 'pending',
      completedAt: null,
      firstCompletedAt: null,
    };
    await db.collection('weekly_plans').insertOne({
      _id: plan,
      workspaceId: ws,
      schemaVersion: 1,
      weekId: week,
      startDate: week,
      endDate: new Date(Date.parse(week) + 6 * 86400000).toISOString().slice(0, 10),
      title: 'Synthetic plan',
      objectives: [],
      objectiveDetails: [],
      tasks: [task],
      notes: '',
      createdAt: now,
      updatedAt: now,
    });
    await db.collection('goals').insertOne({
      _id: goal,
      workspaceId: ws,
      title: 'Private synthetic goal',
      description: '',
      type: 'research',
      scope: 'research',
      status: 'active',
      linkedTaskIds: [week + ':' + task.id],
      targetDate: null,
      relatedWeekId: null,
      relatedRoadmapLevel: null,
      completedAt: null,
      firstCompletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await db.collection('roadmap_levels').insertOne({
      _id: level,
      workspaceId: ws,
      levelNumber: 0,
      year: null,
      title: 'Synthetic level',
      description: '',
      objectives: [],
      status: 'current',
      completedAt: null,
      checkpoints: [
        {
          id: 'one',
          checkpointIdentity: checkpoint,
          title: 'Synthetic checkpoint',
          mandatory: true,
          completed: false,
          validatedAt: null,
          firstValidatedAt: null,
          evidence: '',
          goalIds: [String(goal)],
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
    const notices = h.get(
      'modules/notifications/business/services/notifications.service',
      'NotificationsService',
    );
    await t.test(
      'real task completion creates only goal readiness; non-origin tabs and foreign accounts cannot claim it',
      async () => {
        ok(
          await a.client.request(
            '/weekly-plans/' + plan + '/tasks/' + task.id + '/complete',
            { actualMinutes: 25 },
            { method: 'PATCH', headers },
          ),
        );
        const row = await db
          .collection('notifications')
          .findOne({ sourceKey: 'goal:' + goal + ':1' });
        assert.ok(row);
        assert.equal(row.originTab, tab);
        assert.equal(row.originSession, a.context.identity.sessionId);
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ sourceKey: { $regex: '^checkpoint:' } }),
          0,
        );
        const since = new Date(now.getTime() - 1000).toISOString(),
          query = '/notifications?victorySince=' + encodeURIComponent(since);
        const wrong = ok(await a.client.request(query, undefined, { headers: otherHeaders }));
        assert.equal(wrong.ownPresentationIds.length, 0);
        assert.ok(!wrong.presentationIds.includes(row._id));
        const own = ok(await a.client.request(query, undefined, { headers }));
        assert.ok(own.ownPresentationIds.includes(row._id));
        assert.equal(own.items[0].originTab, undefined);
        assert.equal(own.items[0].originSession, undefined);
        assert.equal(
          ok(
            await a.client.request(
              '/notifications/presentations/claim',
              { ids: [row._id], since },
              { headers: otherHeaders },
            ),
          ).items.length,
          0,
        );
        assert.equal(
          ok(
            await b.client.request(
              '/notifications/presentations/claim',
              { ids: [row._id], since },
              { headers },
            ),
          ).items.length,
          0,
        );
        const claimed = ok(
          await a.client.request(
            '/notifications/presentations/claim',
            { ids: [row._id], since },
            { headers },
          ),
        );
        assert.equal(claimed.items.length, 1);
        assert.equal(claimed.items[0].desktopTitle, 'Goal ready for validation');
        assert.equal(claimed.items[0].desktopDetails, false);
      },
    );
    await t.test(
      'manual goal then checkpoint validation creates the exact readiness sequence and first milestone once',
      async () => {
        ok(
          await a.client.request('/goals/' + goal + '/complete', {}, { method: 'PATCH', headers }),
        );
        assert.ok(
          await db
            .collection('notifications')
            .findOne({ sourceKey: 'checkpoint:' + level + ':' + checkpoint + ':1' }),
        );
        assert.equal(
          await db.collection('notifications').countDocuments({ sourceKey: { $regex: '^level:' } }),
          0,
        );
        await h.writer.run(ctx, ['CHECKPOINT_VALIDATE'], (s) =>
          db.collection('roadmap_levels').updateOne(
            { _id: level },
            {
              $set: {
                'checkpoints.0.completed': true,
                'checkpoints.0.validatedAt': now,
                'checkpoints.0.firstValidatedAt': now,
              },
            },
            { session: s },
          ),
        );
        assert.ok(
          await db.collection('notifications').findOne({ sourceKey: 'level:' + level + ':1' }),
        );
        assert.equal(
          await db.collection('notifications').countDocuments({
            category: 'milestones',
            sourceKey: 'checkpoint-validated:' + level + ':' + checkpoint,
          }),
          1,
        );
        await h.writer.run(ctx, ['ROADMAP_UPDATE'], (s) =>
          db
            .collection('roadmap_levels')
            .updateOne(
              { _id: level },
              { $set: { status: 'completed', completedAt: now } },
              { session: s },
            ),
        );
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ sourceKey: 'level-completed:' + level, category: 'milestones' }),
          1,
        );
      },
    );
    await t.test(
      'historical checkpoint and level revalidation are positive feedback without duplicate milestones, rewards or progression',
      async () => {
        const later = new Types.ObjectId();
        await db.collection('roadmap_levels').insertOne({
          _id: later,
          workspaceId: ws,
          levelNumber: 1,
          year: 1,
          title: 'Current later level',
          status: 'current',
          completedAt: null,
          checkpoints: [],
        });
        const xp = await db.collection('xp_transactions').countDocuments({});
        await h.writer.run(ctx, ['CHECKPOINT_VALIDATE'], (s) =>
          db.collection('roadmap_levels').updateOne(
            { _id: level },
            {
              $set: {
                needsRevalidation: true,
                'checkpoints.0.completed': false,
                'checkpoints.0.validatedAt': null,
              },
            },
            { session: s },
          ),
        );
        await h.writer.run(ctx, ['CHECKPOINT_VALIDATE'], (s) =>
          db.collection('roadmap_levels').updateOne(
            { _id: level },
            {
              $set: {
                'checkpoints.0.completed': true,
                'checkpoints.0.validatedAt': h.clock.now(),
              },
            },
            { session: s },
          ),
        );
        const ready = await db
          .collection('notifications')
          .findOne({ sourceKey: 'level:' + level + ':2' });
        assert.match(ready.title, /Ready for revalidation/);
        assert.ok(
          await db
            .collection('notifications')
            .findOne({ positive: true, sourceKey: { $regex: '^checkpoint-validated:' } }),
        );
        await h.writer.run(ctx, ['ROADMAP_UPDATE'], (s) =>
          db
            .collection('roadmap_levels')
            .updateOne({ _id: level }, { $set: { needsRevalidation: false } }, { session: s }),
        );
        assert.ok(
          await db
            .collection('notifications')
            .findOne({ positive: true, sourceKey: { $regex: '^level-completed:' } }),
        );
        assert.equal(
          await db
            .collection('notifications')
            .countDocuments({ category: 'milestones', sourceKey: 'level-completed:' + level }),
          1,
        );
        assert.equal(
          await db.collection('notifications').countDocuments({
            category: 'milestones',
            sourceKey: 'checkpoint-validated:' + level + ':' + checkpoint,
          }),
          1,
        );
        assert.equal(
          (await db.collection('roadmap_levels').findOne({ _id: level })).completedAt.toISOString(),
          now.toISOString(),
        );
        assert.equal(
          (await db.collection('roadmap_levels').findOne({ _id: later })).status,
          'current',
        );
        assert.equal(await db.collection('xp_transactions').countDocuments({}), xp);
      },
    );
    await t.test(
      'independent immediate reset preserves other saved scopes and history with stale-write protection',
      async () => {
        let p = ok(await a.client.request('/notifications/preferences'));
        const body = {
          version: p.version,
          categories: p.categories,
          reminders: p.reminders,
          leadMinutes: p.leadMinutes,
          dailyHour: p.dailyHour,
          quietStart: p.quietStart,
          quietEnd: p.quietEnd,
          reminderSettings: defaultReminderSettings(zone),
          celebrations: {
            soundEnabled: false,
            style: 'triumph',
            volume: 37,
            confettiEnabled: false,
          },
          desktopDetails: true,
          notificationQuiet: { enabled: false, start: '22:17', end: '08:12' },
        };
        body.reminderSettings.rules.tasks.time = '19:17';
        const version = ok(await a.client.request('/notifications/preferences', body)).version,
          count = await db.collection('notifications').countDocuments({});
        p = ok(
          await a.client.request('/notifications/preferences/reset', {
            scope: 'notifications',
            version,
          }),
        );
        assert.equal(p.celebrations.volume, 60);
        assert.equal(p.celebrations.style, 'achievement');
        assert.equal(p.desktopDetails, false);
        assert.equal(p.reminderSettings.rules.tasks.time, '19:17');
        assert.equal(
          (
            await a.client.request('/notifications/preferences/reset', {
              scope: 'reminders',
              version,
            })
          ).status,
          409,
        );
        p = ok(
          await a.client.request('/notifications/preferences/reset', {
            scope: 'reminders',
            version: p.version,
            timezone: 'Asia/Kathmandu',
          }),
        );
        assert.equal(p.reminderSettings.rules.tasks.time, '18:00');
        assert.equal(p.reminderSettings.timezone, 'Asia/Kathmandu');
        assert.equal(await db.collection('notifications').countDocuments({}), count);
        assert.ok(p.timezones.length > 300);
        assert.equal((await b.client.request('/notifications/preferences')).body.version, 0);
      },
    );
    await t.test(
      'a schedule edit after delivery preserves unpresented daily reminder eligibility without resending',
      async () => {
        const p = ok(await a.client.request('/notifications/preferences')),
          reminders = h.get(
            'modules/notifications/business/services/reminders.service',
            'RemindersService',
          );
        p.reminderSettings = defaultReminderSettings(zone);
        p.reminderSettings.quietEnabled = false;
        p.reminderSettings.rules.tasks.time = '00:00';
        await db
          .collection('notification_preferences')
          .updateOne(
            { _id: noticeKey(ctx.userId, ctx.workspaceId) },
            { $set: { reminderSettings: p.reminderSettings }, $unset: { reminderChangedAt: '' } },
          );
        await db
          .collection('weekly_plans')
          .updateOne({ _id: plan }, { $set: { 'tasks.0.status': 'pending' } });
        await reminders.discover();
        await reminders.discover();
        await reminders.drain();
        const job = await db
            .collection('notification_reminders')
            .findOne({ userId: ctx.userId, kind: 'tasks' }),
          row = await db.collection('notifications').findOne({ sourceKey: 'reminder:' + job._id });
        assert.equal(job.state, 'delivered');
        assert.ok(row);
        p.reminderSettings.rules.tasks.time = '23:15';
        await db
          .collection('notification_preferences')
          .updateOne(
            { _id: noticeKey(ctx.userId, ctx.workspaceId) },
            { $set: { reminderSettings: p.reminderSettings } },
          );
        assert.equal(await notices.researchCurrent(a.context.identity, row), true);
        await reminders.discover();
        await reminders.discover();
        await reminders.drain();
        assert.equal(
          await db.collection('notifications').countDocuments({ sourceKey: 'reminder:' + job._id }),
          1,
        );
      },
    );
  },
);

test('pending-task completion before dispatch suppresses the grouped reminder', async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const date = h.clock.now().toISOString().slice(0, 10);
  h.clock.instant = Date.parse(date + 'T10:00:00Z');
  const a = await h.actor('completed-before-reminder@example.test');
  const p = ok(await a.client.request('/notifications/preferences'));
  const settings = defaultReminderSettings('UTC');
  settings.quietEnabled = false;
  settings.rules.tasks.time = '11:00';
  ok(
    await a.client.request('/notifications/preferences', {
      version: p.version,
      categories: p.categories,
      reminders: p.reminders,
      leadMinutes: p.leadMinutes,
      dailyHour: p.dailyHour,
      quietStart: p.quietStart,
      quietEnd: p.quietEnd,
      reminderSettings: settings,
    }),
  );
  const id = new Types.ObjectId();
  await h.connection.collection('weekly_plans').insertOne({
    _id: id,
    workspaceId: new Types.ObjectId(a.context.workspaceId),
    weekId: date,
    tasks: [{ id: 'before', date, status: 'pending' }],
  });
  const reminders = h.get(
    'modules/notifications/business/services/reminders.service',
    'RemindersService',
  );
  await reminders.discover();
  await reminders.discover();
  const job = await h.connection.collection('notification_reminders').findOne({ kind: 'tasks' });
  assert.equal(job.state, 'pending');
  // Only this test-owned source is changed, before the actual guarded drain.
  await h.connection.collection('weekly_plans').updateOne(
    { _id: id },
    {
      $set: { 'tasks.0.status': 'completed' },
    },
  );
  h.clock.instant = Date.parse(date + 'T11:00:00Z');
  await reminders.drain();
  assert.equal(
    (await h.connection.collection('notification_reminders').findOne({ _id: job._id })).state,
    'obsolete',
  );
  assert.equal(
    await h.connection.collection('notifications').countDocuments({ reminderKind: 'tasks' }),
    0,
  );
  await reminders.drain();
  assert.equal(
    await h.connection.collection('notifications').countDocuments({ reminderKind: 'tasks' }),
    0,
  );
});

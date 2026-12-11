const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
const {
  competitionRules,
  ranked,
} = require('../../dist-auth/modules/competitions/business/services/competition-rules');
const {
  RESTORE_CONFIRMATION,
} = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { getConnectionToken } = require('@nestjs/mongoose');
const { AuthSettings } = require('../../dist-auth/auth/auth-settings');
const {
  NotificationDeliveryService,
} = require('../../dist-auth/modules/notifications/business/services/notification-delivery.service');
const {
  ResendEmail,
  EmailDeliveryError,
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
const version = (r) => ({ headers: { 'If-Match': JSON.stringify(r.editVersion) } });
test('competition calendar boundaries, target policy and shared ranks', () => {
  const base = {
    title: 'Synthetic',
    description: '',
    type: 'race',
    metric: 'tasks',
    target: 3,
    startDate: '2027-03-14',
    endDate: '2027-03-14',
    timezone: 'America/New_York',
  };
  const r = competitionRules(base, base.timezone, new Date('2027-03-01'));
  assert.equal(r.endsAt - r.startsAt, 23 * 3600000);
  assert.throws(() =>
    competitionRules({ ...base, target: 0 }, base.timezone, new Date('2027-03-01')),
  );
  assert.throws(() =>
    competitionRules({ ...base, type: 'challenge' }, base.timezone, new Date('2027-03-01')),
  );
  assert.throws(() =>
    competitionRules({ ...base, startDate: '2027-02-30' }, base.timezone, new Date('2027-03-01')),
  );
  assert.deepEqual(
    ranked([
      { userId: 'a', score: 5, eligible: true },
      { userId: 'b', score: 5, eligible: true },
      { userId: 'c', score: 3, eligible: true },
    ]).map((row) => row.rank),
    [1, 1, 3],
  );
});
test('social email supports arbitrary configured recipients, stable provider idempotency and sanitized failures', async () => {
  const calls = [];
  const provider = new ResendEmail(
    randomUUID(),
    'PhD Quest <sender@example.org>',
    async (_url, options) => {
      calls.push(options);
      return new Response(JSON.stringify({ id: 'synthetic-provider-id' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  );
  const input = {
    to: 'recipient@example.org',
    subject: 'Synthetic',
    text: 'Sign in to review',
    html: '<p>Sign in to review</p>',
  };
  assert.equal(
    (await provider.send(input, { idempotencyKey: 'fixed-synthetic-job' })).providerId,
    'synthetic-provider-id',
  );
  await provider.send(input, { idempotencyKey: 'fixed-synthetic-job' });
  assert.equal(calls[0].headers['Idempotency-Key'], calls[1].headers['Idempotency-Key']);
  assert.deepEqual(JSON.parse(calls[0].body).to, ['recipient@example.org']);
  for (const status of [403, 429, 503]) {
    const failed = new ResendEmail(
      randomUUID(),
      'sender@example.org',
      async () => new Response('private provider content', { status }),
    );
    await assert.rejects(
      () => failed.send(input),
      (e) =>
        e instanceof EmailDeliveryError &&
        e.status === status &&
        e.retryable === (status !== 403) &&
        !e.message.includes('private'),
    );
  }
});
test(
  'owned synthetic social API, competition evidence and delivery lifecycle',
  { timeout: 240000 },
  async (t) => {
    const h = await coreHarness();
    let restarted;
    t.after(async () => {
      if (restarted) await restarted.close();
      await h.close();
    });
    // Recent synthetic time keeps real MongoDB TTL cleanup from expiring live test sessions.
    const anchor = Date.parse(
      new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10) + 'T12:00:00Z',
    );
    const day = (offset) => new Date(anchor + offset * 86400000).toISOString().slice(0, 10);
    h.clock.instant = anchor;
    const actors = [];
    for (const name of ['a', 'b', 'c', 'd']) {
      const actor = await h.actor('social-' + name + '@example.test');
      actor.email = 'social-' + name + '@example.test';
      actors.push(actor);
    }
    const [a, b, c, d] = actors,
      call = async (actor, path, body, options) =>
        ok(await actor.client.request(path, body, options));
    const db = h.connection.db;
    const init = async (actor) => call(actor, '/friends/initialize', {});
    const plan = async (actor) => {
      const p = await call(actor, '/weekly-plans/planning/preview', {
        requestId: randomUUID(),
        kind: 'create-plan',
        date: day(1),
        plan: {
          title: 'Synthetic social evidence',
          tasks: [
            {
              id: 'one',
              date: day(1),
              title: 'Private task title must never leak',
              estimatedMinutes: 30,
              xpReward: 5,
              priority: 'medium',
              isOptional: false,
              deliverable: 'Private notes',
            },
          ],
          goals: [{ title: 'Private goal must never leak', scope: 'research' }],
        },
      });
      return call(actor, '/weekly-plans/planning/confirm', {
        command: p.command,
        revision: p.revision,
        digest: p.digest,
      });
    };
    const connect = async (first, second) => {
      const r = await call(first, '/friends/requests', { by: 'email', value: second.email });
      await call(second, '/friends/' + r.id + '/accept', { version: r.version });
      return r;
    };
    let ab, plans, code;
    await t.test(
      'guarded friend-code initialization is idempotent; GETs do not initialize',
      async () => {
        assert.equal((await call(a, '/friends')).pagination.total, 0);
        assert.equal(await db.collection('social_profiles').countDocuments(), 0);
        code = (await init(a)).friendCode;
        assert.match(code, /^[A-F0-9]{24}$/);
        assert.equal((await init(a)).friendCode, code);
        for (const actor of [b, c, d]) await init(actor);
        assert.equal((await h.client().request('/friends')).status, 401);
        assert.equal(
          (
            await a.client.request(
              '/friends/initialize',
              {},
              { headers: { 'X-CSRF-Token': 'invalid' } },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await a.client.request(
              '/friends/initialize',
              {},
              { headers: { Origin: 'https://untrusted.example' } },
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      'exact authenticated discovery, invalid/self recipients and no public directory',
      async () => {
        assert.deepEqual(await call(b, '/friends/discover', { by: 'code', value: code }), {
          eligible: true,
        });
        assert.deepEqual(
          await call(a, '/friends/discover', { by: 'email', value: b.email.toUpperCase() }),
          { eligible: true },
        );
        for (const input of [
          { by: 'email', value: 'absent@example.test' },
          { by: 'code', value: 'invalid' },
          { by: 'email', value: a.email },
        ])
          assert.equal((await a.client.request('/friends/requests', input)).status, 400);
        assert.equal(
          (
            await a.client.request('/friends/discover', {
              by: 'email',
              value: b.email,
              workspaceId: b.context.workspaceId,
            })
          ).status,
          400,
        );
      },
    );
    await t.test(
      'requests, scoped notifications, acceptance and duplicate rejection are atomic',
      async () => {
        const r = await call(a, '/friends/requests', { by: 'email', value: b.email });
        const incoming = await call(b, '/friends?list=incoming&pageSize=1');
        assert.equal(incoming.pagination.total, 1);
        assert.equal(incoming.items[0].id, r.id);
        assert.equal(JSON.stringify(incoming).includes('@'), false);
        assert.equal(
          (await a.client.request('/friends/requests', { by: 'email', value: b.email })).status,
          409,
        );
        const n = (await call(b, '/notifications')).items[0];
        assert.equal((await call(b, '/notifications/' + n._id + '/context')).actions.length, 2);
        assert.equal(
          (await c.client.request('/notifications/' + n._id + '/read-state', { state: 'read' }))
            .status,
          404,
        );
        await call(b, '/notifications/' + n._id + '/action', {
          action: 'accept',
          version: r.version,
        });
        ab = r;
        assert.deepEqual((await call(b, '/notifications/' + n._id + '/context')).actions, []);
        assert.equal(
          (
            await b.client.request('/notifications/' + n._id + '/action', {
              action: 'accept',
              version: r.version,
            })
          ).status,
          409,
        );
        assert.equal((await call(a, '/friends')).pagination.total, 1);
        assert.equal(
          (await a.client.request('/friends/requests', { by: 'email', value: b.email })).status,
          409,
        );
      },
    );
    await t.test(
      'crossed simultaneous requests never imply acceptance; cancellation and re-request work',
      async () => {
        const results = await Promise.all([
          a.client.request('/friends/requests', { by: 'email', value: c.email }),
          c.client.request('/friends/requests', { by: 'email', value: a.email }),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
        const sent = results[0].status === 201 ? a : c;
        const r = results.find((r) => r.status === 201).body;
        assert.equal((await db.collection('friendships').findOne({ _id: r.id })).status, 'pending');
        await call(sent, '/friends/' + r.id + '/cancel', { version: r.version });
        await connect(a, c);
        await connect(c, d);
        await connect(a, d);
      },
    );
    await t.test(
      'decline applies a seven-day pair cooldown and emits only in-app feedback',
      async () => {
        const r = await call(b, '/friends/requests', { by: 'email', value: d.email });
        await call(d, '/friends/' + r.id + '/decline', { version: r.version });
        assert.equal(
          (await b.client.request('/friends/requests', { by: 'email', value: d.email })).status,
          409,
        );
        assert.equal(
          (await d.client.request('/friends/requests', { by: 'email', value: b.email })).status,
          409,
        );
      },
    );
    await t.test(
      'authorized aggregate profiles and all leaderboard metric/period contracts preserve privacy',
      async () => {
        for (const actor of actors) await call(actor, '/research/initialization/empty', {});
        plans = await Promise.all([plan(a), plan(b)]);
        assert.equal(
          (await b.client.request('/friends/' + c.context.userId + '/profile')).status,
          404,
        );
        const p = await call(a, '/friends/' + b.context.userId + '/profile');
        assert.equal(p.metrics.xp, 0);
        assert.equal(p.coverage.completeHistory, false);
        assert.equal(JSON.stringify(p).includes('Private'), false);
        assert.equal(JSON.stringify(p).includes('@'), false);
        for (const metric of ['xp', 'tasks', 'focus', 'streak', 'goals'])
          for (const period of ['weekly', 'monthly', 'all']) {
            const page = await call(
              a,
              '/friends/leaderboard?metric=' + metric + '&period=' + period + '&pageSize=2',
            );
            assert.equal(page.pagination.total, 4);
            assert.equal(page.items.length, 2);
            assert.equal(page.items[0].rank, 1);
          }
      },
    );
    const contests = {};
    const create = async (
      owner,
      label,
      metric = 'tasks',
      type = 'challenge',
      target,
      startDate = day(1),
      endDate = day(1),
    ) =>
      call(owner, '/competitions', {
        title: label,
        description: 'Synthetic competition',
        type,
        metric,
        ...(target ? { target } : {}),
        startDate,
        endDate,
        timezone: owner.context.identity.user.timezone,
      });
    const invite = async (owner, guest, comp) => {
      await call(owner, '/competitions/' + comp.id + '/invitations', {
        userId: guest.context.userId,
        version: comp.version,
      });
      await call(guest, '/competitions/' + comp.id + '/accept', { version: comp.version });
    };
    await t.test(
      'private future competitions validate dates, types, invitation ownership and rule versions',
      async () => {
        assert.equal(
          (
            await a.client.request('/competitions', {
              title: 'bad',
              type: 'race',
              metric: 'tasks',
              startDate: day(1),
              endDate: day(1),
              timezone: 'Africa/Casablanca',
            })
          ).status,
          400,
        );
        contests.xp = await create(a, 'XP race', 'xp', 'race', 5);
        await invite(a, b, contests.xp);
        assert.equal((await c.client.request('/competitions/' + contests.xp.id)).status, 404);
        const edited = await call(
          a,
          '/competitions/' + contests.xp.id,
          {
            title: 'XP race revised',
            type: 'race',
            metric: 'xp',
            target: 5,
            startDate: day(1),
            endDate: day(2),
            timezone: 'Africa/Casablanca',
            version: 1,
          },
          { method: 'PATCH' },
        );
        assert.equal(edited.acceptancesReset, true);
        assert.equal(edited.version, 2);
        assert.equal(
          (await b.client.request('/competitions/' + contests.xp.id + '/accept', { version: 1 }))
            .status,
          409,
        );
        await call(b, '/competitions/' + contests.xp.id + '/accept', { version: 2 });
        contests.xp = edited;
        assert.equal(
          (
            await b.client.request('/competitions/' + contests.xp.id + '/invitations', {
              userId: c.context.userId,
              version: 2,
            })
          ).status,
          404,
        );
        for (const [key, metric, type, target] of [
          ['tasks', 'tasks', 'challenge'],
          ['focus', 'focus', 'race', 30],
          ['focusChallenge', 'focus', 'challenge'],
          ['goals', 'goals', 'race', 1],
          ['deadline', 'xp', 'race', 999],
        ]) {
          contests[key] = await create(a, key, metric, type, target);
          await invite(a, b, contests[key]);
        }
        contests.streak = await create(
          a,
          'Streak challenge',
          'streak',
          'challenge',
          undefined,
          day(1),
          day(3),
        );
        await invite(a, b, contests.streak);
        contests.zero = await create(c, 'Zero challenge', 'goals');
        await invite(c, d, contests.zero);
        contests.insufficient = await create(c, 'Insufficient participants');
        contests.withdraw = await create(a, 'Withdrawal challenge');
        await invite(a, b, contests.withdraw);
        await invite(a, c, contests.withdraw);
        const scheduled = await call(b, '/competitions/' + contests.focus.id);
        assert.equal(scheduled.participants[0].score, 0);
        assert.equal(scheduled.participants[0].rank, null);
      },
    );
    await t.test(
      'twenty-person capacity, metadata-only edits and creator cancellation preserve invitation safeguards',
      async () => {
        const maximum = await create(a, 'Capacity');
        const rows = Array.from({ length: 19 }, () => {
          const id = new Types.ObjectId().toString();
          return {
            _id: maximum.id + ':' + id,
            competitionId: maximum.id,
            userId: id,
            workspaceId: a.context.workspaceId,
            status: 'invited',
            version: 1,
            score: 0,
            targetAchievedAt: null,
            invitedAt: h.clock.now(),
            acceptedAt: null,
            withdrawnAt: null,
          };
        });
        await db.collection('competition_members').insertMany(rows);
        assert.equal(
          (
            await a.client.request('/competitions/' + maximum.id + '/invitations', {
              userId: b.context.userId,
              version: 1,
            })
          ).status,
          409,
        );
        const edited = await call(
          a,
          '/competitions/' + contests.tasks.id,
          {
            title: 'Metadata only',
            description: 'Reworded',
            type: 'challenge',
            metric: 'tasks',
            startDate: day(1),
            endDate: day(1),
            timezone: 'Africa/Casablanca',
            version: 1,
          },
          { method: 'PATCH' },
        );
        assert.equal(edited.acceptancesReset, false);
        assert.equal(
          (await call(b, '/competitions/' + contests.tasks.id)).currentUser.status,
          'accepted',
        );
        const cancelled = await create(a, 'Creator withdrawal');
        await invite(a, b, cancelled);
        await call(a, '/competitions/' + cancelled.id + '/withdraw', {});
        assert.equal((await call(b, '/competitions/' + cancelled.id)).reason, 'creator-withdrew');
      },
    );
    await t.test(
      'friend removal revokes aggregate access immediately but preserves accepted competitions',
      async () => {
        await call(a, '/friends/' + ab.id + '/remove', { version: ab.version });
        assert.equal(
          (await a.client.request('/friends/' + b.context.userId + '/profile')).status,
          404,
        );
        const league = await call(a, '/friends/leaderboard');
        assert.equal(
          league.items.some((r) => r.userId === b.context.userId),
          false,
        );
        assert.equal(
          (await call(b, '/competitions/' + contests.xp.id)).currentUser.status,
          'accepted',
        );
      },
    );
    let focus;
    await t.test(
      'a server-measured focus session may start before the competition window',
      async () => {
        h.clock.instant = Date.parse(contests.focus.startsAt) - 5000;
        focus = await call(a, '/focus-sessions/start', {
          sessionId: randomUUID(),
          ownerId: randomUUID(),
          kind: 'focus',
          mode: 'stopwatch',
          targetSeconds: null,
          taskRef: null,
        });
      },
    );
    const complete = async (actor, index) =>
      call(
        actor,
        '/weekly-plans/' + plans[index].plans[0].id + '/tasks/one/complete',
        {},
        { method: 'PATCH' },
      );
    await t.test(
      'simultaneous target achievements use authoritative timestamps and produce shared winners',
      async () => {
        h.clock.instant = Date.parse(contests.xp.startsAt) + 1000;
        await Promise.all([complete(a, 0), complete(b, 1)]);
        h.clock.advance(1);
        const result = await call(a, '/competitions/' + contests.xp.id + '/reconcile', {});
        assert.equal(result.state, 'completed');
        assert.equal(result.reason, 'target-reached');
        assert.equal(result.winners.length, 2);
        assert.equal(result.completedAt, new Date(h.clock.instant - 1).toISOString());
        const original = JSON.stringify(result.participants);
        await call(a, '/competitions/' + contests.xp.id + '/reconcile', {});
        assert.equal(
          JSON.stringify((await call(a, '/competitions/' + contests.xp.id)).participants),
          original,
        );
      },
    );
    await t.test(
      'reopening/recompletion does not duplicate task or XP competition score',
      async () => {
        const planId = plans[0].plans[0].id;
        await call(a, '/weekly-plans/' + planId + '/tasks/one/reopen', {}, { method: 'PATCH' });
        await complete(a, 0);
        const tasks = await call(a, '/competitions/' + contests.tasks.id);
        assert.equal(tasks.currentUser.score, 1);
        const race = await call(a, '/competitions/' + contests.xp.id);
        assert.equal(race.participants.find((p) => p.userId === a.context.userId).score, 5);
      },
    );
    await t.test(
      'focus boundaries, embedded breaks and finalized measured duration exclude paused/break time',
      async () => {
        h.clock.instant = Date.parse(contests.focus.startsAt) + 10000;
        const current = await call(a, '/focus-sessions/current');
        focus = await call(
          a,
          '/focus-sessions/' + current.sessionId + '/breaks',
          { breakId: randomUUID(), targetSeconds: 300 },
          version(current),
        );
        h.clock.advance(300000);
        focus = await call(
          a,
          '/focus-sessions/' + focus.sessionId + '/breaks/' + focus.break.breakId + '/reconcile',
          {},
          version(focus),
        );
        focus = await call(
          a,
          '/focus-sessions/' + focus.sessionId + '/resume',
          { ownerId: randomUUID() },
          version(focus),
        );
        h.clock.advance(20000);
        focus = await call(a, '/focus-sessions/' + focus.sessionId + '/stop', {}, version(focus));
        assert.equal(focus.focusedSeconds, 35);
        const live = await call(a, '/competitions/' + contests.focus.id);
        assert.equal(live.currentUser.score, 30);
        h.clock.advance(1);
        const result = await call(a, '/competitions/' + contests.focus.id + '/reconcile', {});
        assert.deepEqual(result.winners, [a.context.userId]);
        const corrected = await call(
          a,
          '/focus-sessions/' + focus.sessionId + '/correction',
          { effectiveMinutes: 99 },
          version(focus),
        );
        assert.ok(corrected);
        assert.equal((await call(a, '/competitions/' + contests.focus.id)).currentUser.score, 30);
        focus = corrected;
      },
    );
    await t.test(
      'discard revokes active challenge duration but never rewrites an already-ended race',
      async () => {
        await call(a, '/focus-sessions/' + focus.sessionId + '/discard', {}, version(focus));
        assert.equal(
          (await call(a, '/competitions/' + contests.focusChallenge.id)).currentUser.score,
          0,
        );
        assert.equal((await call(a, '/competitions/' + contests.focus.id)).currentUser.score, 30);
        const breakTimer = await call(a, '/focus-sessions/start', {
          sessionId: randomUUID(),
          ownerId: randomUUID(),
          kind: 'break',
          mode: 'countdown',
          targetSeconds: 300,
          taskRef: null,
        });
        h.clock.advance(300000);
        await call(
          a,
          '/focus-sessions/' + breakTimer.sessionId + '/reconcile',
          {},
          version(breakTimer),
        );
        assert.equal(
          (await call(a, '/competitions/' + contests.focusChallenge.id)).currentUser.score,
          0,
        );
      },
    );
    await t.test(
      'first goal validation is scored once and never exposes private goal content',
      async () => {
        const id = plans[0].goals[0].id;
        await call(a, '/goals/' + id + '/complete', {}, { method: 'PATCH' });
        await call(a, '/goals/' + id + '/reopen', {}, { method: 'PATCH' });
        await call(a, '/goals/' + id + '/complete', {}, { method: 'PATCH' });
        h.clock.advance(1);
        const result = await call(a, '/competitions/' + contests.goals.id + '/reconcile', {});
        assert.equal(result.currentUser.score, 1);
        assert.equal(JSON.stringify(result).includes('Private goal'), false);
      },
    );
    await t.test(
      'start eligibility, active withdrawal and no post-start joining or editing',
      async () => {
        assert.equal(
          (await call(c, '/competitions/' + contests.insufficient.id + '/reconcile', {})).reason,
          'insufficient-at-start',
        );
        assert.equal(
          (await b.client.request('/competitions/' + contests.tasks.id + '/accept', { version: 1 }))
            .status,
          409,
        );
        assert.equal(
          (await a.client.request('/competitions/' + contests.tasks.id + '/cancel', { version: 1 }))
            .status,
          409,
        );
        await call(a, '/competitions/' + contests.withdraw.id + '/withdraw', {});
        assert.equal((await call(b, '/competitions/' + contests.withdraw.id)).state, 'active');
        await call(b, '/competitions/' + contests.withdraw.id + '/withdraw', {});
        assert.equal(
          (await call(c, '/competitions/' + contests.withdraw.id)).reason,
          'insufficient-remaining-participants',
        );
      },
    );
    await t.test(
      'deadline settlement freezes tied challenge ranks, zero-activity challenges and targetless races',
      async () => {
        h.clock.instant = Date.parse(contests.tasks.endsAt) - 5000;
        const late = await call(b, '/focus-sessions/start', {
          sessionId: randomUUID(),
          ownerId: randomUUID(),
          kind: 'focus',
          mode: 'stopwatch',
          targetSeconds: null,
          taskRef: null,
        });
        h.clock.advance(10000);
        await call(b, '/focus-sessions/' + late.sessionId + '/stop', {}, version(late));
        assert.equal(
          (await call(b, '/competitions/' + contests.focusChallenge.id)).currentUser.score,
          0,
        );
        const result = await call(a, '/competitions/' + contests.tasks.id + '/reconcile', {});
        assert.equal(result.state, 'completed');
        assert.equal(result.winners.length, 2);
        assert.ok(result.participants.every((p) => p.rank === 1));
        assert.deepEqual(
          (await call(c, '/competitions/' + contests.zero.id + '/reconcile', {})).winners,
          [],
        );
        const race = await call(a, '/competitions/' + contests.deadline.id + '/reconcile', {});
        assert.equal(race.reason, 'deadline-without-target');
        assert.deepEqual(race.winners, []);
        assert.deepEqual(
          (await call(a, '/competitions/' + contests.focusChallenge.id + '/reconcile', {})).winners,
          [],
        );
      },
    );
    await t.test(
      'same task on consecutive qualifying days contributes to streak, not duplicate task scoring',
      async () => {
        const id = plans[0].plans[0].id;
        await call(a, '/weekly-plans/' + id + '/tasks/one/reopen', {}, { method: 'PATCH' });
        await complete(a, 0);
        h.clock.advance(86400000);
        await call(a, '/weekly-plans/' + id + '/tasks/one/reopen', {}, { method: 'PATCH' });
        await complete(a, 0);
        assert.equal((await call(a, '/competitions/' + contests.streak.id)).currentUser.score, 3);
      },
    );
    await t.test(
      'backup restoration excludes social records, forfeits ongoing scoring and preserves final results',
      async () => {
        const before = JSON.stringify(
          await db
            .collection('competition_members')
            .find({ competitionId: contests.xp.id })
            .sort({ _id: 1 })
            .toArray(),
        );
        const backup = await call(a, '/backup/export');
        assert.equal('friendships' in backup.data, false);
        assert.equal('competitionMembers' in backup.data, false);
        const stale = await call(a, '/backup/preview', { backup });
        assert.equal(stale.socialImpact.competitions, 1);
        const future = await create(
          a,
          'New participation after restore preview',
          'tasks',
          'challenge',
          undefined,
          day(5),
          day(5),
        );
        assert.equal(
          (
            await a.client.request('/backup/import', {
              backup,
              revision: stale.revision,
              digest: stale.digest,
              confirmation: RESTORE_CONFIRMATION,
            })
          ).status,
          409,
        );
        const preview = await call(a, '/backup/preview', { backup });
        assert.equal(preview.socialImpact.competitions, 2);
        await call(a, '/backup/import', {
          backup,
          revision: preview.revision,
          digest: preview.digest,
          confirmation: RESTORE_CONFIRMATION,
        });
        assert.equal((await call(a, '/competitions/' + future.id)).currentUser.status, 'withdrawn');
        assert.equal(
          JSON.stringify(
            await db
              .collection('competition_members')
              .find({ competitionId: contests.xp.id })
              .sort({ _id: 1 })
              .toArray(),
          ),
          before,
        );
        assert.equal(
          (await call(a, '/competitions/' + contests.streak.id)).currentUser.status,
          'withdrawn',
        );
      },
    );
    await t.test('retained final participation never blocks new research mutations', async () => {
      const model = await db
        .collection('competition_members')
        .findOne({ userId: b.context.userId, final: { $exists: true } });
      assert.ok(model);
      await db.collection('competition_members').insertMany(
        Array.from({ length: 105 }, () => {
          const competitionId = randomUUID();
          return { ...model, _id: competitionId + ':' + model.userId, competitionId };
        }),
      );
      await call(
        b,
        '/weekly-plans/' + plans[1].plans[0].id + '/tasks/one/reopen',
        {},
        { method: 'PATCH' },
      );
      await complete(b, 1);
    });
    await t.test(
      'persistent notifications support read/unread, mark-all and owned stable pagination',
      async () => {
        const page = await call(a, '/notifications?pageSize=2');
        assert.equal(page.items.length, 2);
        assert.ok(page.pagination.total > 2);
        assert.equal(new Set(page.items.map((n) => n._id)).size, 2);
        await call(a, '/notifications/' + page.items[0]._id + '/read-state', { state: 'read' });
        await call(a, '/notifications/' + page.items[0]._id + '/read-state', { state: 'unread' });
        await call(a, '/notifications/read-all', {});
        assert.equal((await call(a, '/notifications/unread-count')).unread, 0);
      },
    );
    await t.test(
      'email outbox ignores obsolete invitations and isolates provider failure from successful actions',
      async () => {
        const delivery = h.get(
          'modules/notifications/business/services/notification-delivery.service',
          'NotificationDeliveryService',
        );
        const received = await call(b, '/friends/requests', { by: 'email', value: c.email });
        assert.equal(received.status, 'pending');
        h.mail.fail = true;
        await delivery.drain(20);
        assert.equal(
          (await call(c, '/friends?list=incoming')).items.some((r) => r.id === received.id),
          true,
        );
        const job = await db
          .collection('notification_outbox')
          .findOne({ state: 'pending', attempts: 1 });
        assert.ok(job);
        assert.equal(job.diagnostic, 'delivery-unavailable');
        h.mail.fail = false;
        h.clock.advance(60000);
        await Promise.all([delivery.drain(20), delivery.drain(20)]);
        assert.ok(
          await db.collection('notification_outbox').countDocuments({ state: 'delivered' }),
        );
        assert.ok(await db.collection('notification_outbox').countDocuments({ state: 'obsolete' }));
      },
    );
    await t.test(
      'discovery throttling is durable, bounded and independent of research mutations',
      async () => {
        let limited = false;
        for (let i = 0; i < 16; i++) {
          const result = await d.client.request('/friends/discover', {
            by: 'email',
            value: a.email,
          });
          if (result.status === 429) {
            limited = true;
            break;
          }
        }
        assert.equal(limited, true);
      },
    );
    await t.test(
      'outbox permanent failures, bounded retries and expired ambiguity never duplicate delivery',
      async () => {
        const request = await call(a, '/friends/requests', { by: 'email', value: b.email });
        const notification = await db
          .collection('notifications')
          .findOne({ reference: request.id, version: request.version, type: 'friend-request' });
        const job = await db
          .collection('notification_outbox')
          .findOne({ notificationId: notification._id });
        const repo = h.get(
            'modules/social/persistence/repositories/social.repository',
            'SocialRepository',
          ),
          settings = h.app.get(AuthSettings);
        const failure = new NotificationDeliveryService(
          repo,
          {
            send: async () => {
              throw new EmailDeliveryError(403, false);
            },
          },
          settings,
        );
        await failure.drain(20);
        assert.equal(
          (await db.collection('notification_outbox').findOne({ _id: job._id })).state,
          'failed',
        );
        await db
          .collection('notification_outbox')
          .updateOne(
            { _id: job._id },
            { $set: { state: 'pending', attempts: 5, nextAttemptAt: h.clock.now() } },
          );
        const retry = new NotificationDeliveryService(
          repo,
          {
            send: async () => {
              throw new EmailDeliveryError(503, true);
            },
          },
          settings,
        );
        await retry.drain(20);
        const exhausted = await db.collection('notification_outbox').findOne({ _id: job._id });
        assert.equal(exhausted.state, 'failed');
        assert.equal(exhausted.attempts, 6);
        await retry.drain();
        assert.equal(
          (await db.collection('notification_outbox').findOne({ _id: job._id })).attempts,
          6,
        );
        await db.collection('notification_outbox').updateOne(
          { _id: job._id },
          {
            $set: {
              state: 'processing',
              attempts: 1,
              leaseUntil: new Date(h.clock.instant - 1),
              firstAttemptAt: new Date(h.clock.instant - 24 * 3600000),
            },
          },
        );
        let sends = 0;
        const expired = new NotificationDeliveryService(
          repo,
          {
            send: async () => {
              sends++;
            },
          },
          settings,
        );
        await expired.drain(20);
        assert.equal(sends, 0);
        assert.equal(
          (await db.collection('notification_outbox').findOne({ _id: job._id })).diagnostic,
          'provider-idempotency-window-expired',
        );
      },
    );
    await t.test(
      'decline cooldown expires after seven days without bypassing account authentication',
      async () => {
        h.clock.advance(7 * 86400000);
        for (const actor of [b, d]) {
          await actor.client.flow();
          await call(actor, '/auth/login', { email: actor.email, password: PASSWORD });
        }
        assert.equal(
          (await call(b, '/friends/requests', { by: 'email', value: d.email })).status,
          'pending',
        );
      },
    );
    await t.test(
      'restart recovers durable work and expired leases without changing immutable competition results',
      async () => {
        const frozen = JSON.stringify(
          await db
            .collection('competition_members')
            .find({ competitionId: contests.xp.id })
            .sort({ _id: 1 })
            .toArray(),
        );
        const pending = await db.collection('notification_outbox').findOne({ state: 'pending' });
        assert.ok(pending);
        await db.collection('notification_outbox').updateOne(
          { _id: pending._id },
          {
            $set: {
              state: 'processing',
              attempts: 1,
              firstAttemptAt: h.clock.now(),
              leaseUntil: new Date(h.clock.instant + 1000),
              leaseToken: randomUUID(),
            },
          },
        );
        await h.app.close();
        restarted = await createAuthApplication(h.env, h.clock, false);
        await restarted.listen(0, '127.0.0.1');
        h.app = restarted;
        h.connection = restarted.get(getConnectionToken());
        for (const actor of actors) actor.client.base = await restarted.getUrl();
        h.clock.advance(1001);
        const worker = h.get('modules/social/business/services/social-worker', 'SocialWorker');
        await worker.tick();
        const currentDb = h.connection.db;
        assert.equal(
          (await currentDb.collection('notification_outbox').findOne({ _id: pending._id })).state,
          'delivered',
        );
        assert.equal(
          JSON.stringify(
            await currentDb
              .collection('competition_members')
              .find({ competitionId: contests.xp.id })
              .sort({ _id: 1 })
              .toArray(),
          ),
          frozen,
        );
        const mail = restarted.get(EMAIL_DELIVERY),
          count = mail.messages.length;
        await worker.tick();
        assert.equal(mail.messages.length, count);
        assert.ok((await call(b, '/notifications/unread-count')).unread > 0);
      },
    );
  },
);

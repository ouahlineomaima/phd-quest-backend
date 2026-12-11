const assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto');
const { DemoClient } = require('../ux-demo/client.cjs');
const { environment, ACCOUNTS } = require('./config.cjs');
const { token, messages } = require('./mailpit.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const { getConnectionToken } = require('@nestjs/mongoose');
const { SocialWorker } = require('../../dist-auth/modules/social/business/services/social-worker');
const {
  CompetitionsService,
} = require('../../dist-auth/modules/competitions/business/services/competitions.service');
const {
  NotificationDeliveryService,
} = require('../../dist-auth/modules/notifications/business/services/notification-delivery.service');
const DAY = 86400000,
  shift = (date, n) =>
    new Date(Date.parse(date + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10),
  sunday = (date) => shift(date, -new Date(date + 'T12:00:00Z').getUTCDay());
async function seed(config, db) {
  await messages();
  const now = Date.now(),
    today = new Date(now).toISOString().slice(0, 10),
    clock = new AuthClock();
  let instant = now;
  clock.now = () => new Date(instant);
  const app = await createAuthApplication(environment(config), clock, false);
  // Only this owned offline fixture process uses an explicit clock. Do not let
  // automatic worker ticks settle unrelated fixture windows while seeding.
  app.get(SocialWorker).onApplicationBootstrap = () => {};
  const connection = app.get(getConnectionToken()),
    previous = connection.base.now;
  connection.base.now = () => clock.now();
  const actors = [],
    competitions = {},
    plans = new Map();
  let stage = 'accounts';
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    for (const account of ACCOUNTS) {
      const client = new DemoClient(base);
      await client.request('/auth/flow', {});
      await client.request('/auth/register', {
        email: account.email,
        displayName: account.name,
        password: config.password,
        passwordConfirmation: config.password,
      });
      await client.request('/auth/email/verify', { token: await token(account.email) });
      const login = await client.login({ ...account, password: config.password });
      const code = await client.request('/friends/initialize', {});
      actors.push({ ...account, client, userId: login.user.id, friendCode: code.friendCode });
    }
    stage = 'relationships and initialization';
    console.log('Synthetic accounts verified through Mailpit.');
    instant = Date.parse(shift(today, -36) + 'T09:00:00Z');
    for (const actor of actors) {
      await actor.client.request('/research/initialization', {});
    }
    const [a, b, c, d, e] = actors;
    async function connect(x, y) {
      const r = await x.client.request('/friends/requests', { by: 'email', value: y.email });
      await y.client.request('/friends/' + r.id + '/accept', { version: r.version });
    }
    await connect(a, b);
    await connect(a, c);
    await connect(b, c);
    await d.client.request('/friends/requests', { by: 'email', value: a.email });
    await a.client.request('/friends/requests', { by: 'email', value: e.email });
    async function contest(
      key,
      title,
      type,
      metric,
      start,
      end,
      target,
      invitees = [b, c],
      accept = true,
    ) {
      const result = await a.client.request('/competitions', {
        title,
        description: 'Synthetic local acceptance scenario. Safe to edit.',
        type,
        metric,
        ...(type === 'race' ? { target } : {}),
        startDate: shift(today, start),
        endDate: shift(today, end),
        timezone: 'Africa/Casablanca',
      });
      competitions[key] = result.id;
      for (const p of invitees) {
        await a.client.request('/competitions/' + result.id + '/invitations', {
          userId: p.userId,
          version: result.version,
        });
        if (accept)
          await p.client.request('/competitions/' + result.id + '/accept', {
            version: result.version,
          });
      }
      return result;
    }
    stage = 'competition scenarios';
    await contest('completedRace', 'Finished · First task race', 'race', 'tasks', -3, -3, 1);
    await contest('completedChallenge', 'Finished · XP challenge', 'challenge', 'xp', -3, -3);
    await contest('sharedWinners', 'Finished · Shared victory', 'challenge', 'goals', -2, -2);
    await contest('expiredRace', 'Finished · Unreached target', 'race', 'tasks', -4, -4, 999);
    await contest('activeRace', 'Live · One task from victory', 'race', 'tasks', 0, 7, 3);
    await contest('activeChallenge', 'Live · Focus momentum', 'challenge', 'focus', 0, 7);
    await contest('withdrawal', 'Live · Withdrawal practice', 'challenge', 'xp', 0, 7);
    await contest('upcomingRace', 'Upcoming · Focus sprint', 'race', 'focus', 1, 7, 6000);
    await contest(
      'upcomingChallenge',
      'Upcoming · Weekly consistency',
      'challenge',
      'streak',
      1,
      7,
    );
    await contest(
      'pendingInvite',
      'Invitation · Reading together',
      'challenge',
      'tasks',
      1,
      7,
      undefined,
      [b],
      false,
    );
    const pending = await b.client.request('/competitions', {
      title: 'Invitation · Your next research challenge',
      description: 'Primary account has not responded.',
      type: 'race',
      metric: 'tasks',
      target: 5,
      startDate: shift(today, 1),
      endDate: shift(today, 7),
      timezone: 'Africa/Casablanca',
    });
    competitions.incomingInvitation = pending.id;
    await b.client.request('/competitions/' + pending.id + '/invitations', {
      userId: a.userId,
      version: pending.version,
    });
    const cancelled = await contest(
      'cancelled',
      'Cancelled · Planning changed',
      'challenge',
      'tasks',
      2,
      5,
    );
    await a.client.request('/competitions/' + cancelled.id + '/cancel', {
      version: cancelled.version,
    });
    stage = 'research fixtures';
    console.log('Relationships and scheduled competitions prepared.');
    const days = [-35, -14, -7, -4, -3, -2, -1, 0],
      weekIds = [...new Set(days.map((n) => sunday(shift(today, n))))];
    for (const actor of actors.slice(0, 5)) {
      const weeks = [];
      for (const week of weekIds) {
        const dates = days.map((n) => shift(today, n)).filter((date) => sunday(date) === week);
        const tasks = dates.flatMap((date) =>
          Array.from({ length: 5 }, (_, n) => ({
            id: 'research-' + date + '-' + n,
            date,
            title: [
              'Read and annotate a research paper',
              'Summarize the evidence',
              'Refine a research question',
              'Review a study protocol',
              'Write a synthesis note',
            ][n],
            description: 'Synthetic evidence for social acceptance.',
            estimatedMinutes: 10,
            xpReward: 10,
            priority: 'medium',
            isOptional: false,
            deliverable: 'A concise research note',
          })),
        );
        const p = await actor.client.request('/weekly-plans/planning/preview', {
          requestId: randomUUID(),
          kind: 'create-plan',
          date: week,
          plan: { title: 'Research practice · ' + week, tasks },
        });
        const saved = await actor.client.request('/weekly-plans/planning/confirm', {
          command: p.command,
          revision: p.revision,
          digest: p.digest,
        });
        weeks.push(saved.plans[0]);
      }
      plans.set(actor.userId, weeks);
    }
    async function complete(actor, date, n) {
      const plan = plans.get(actor.userId).find((p) => p.weekId === sunday(date));
      await actor.client.patch(
        '/weekly-plans/' + plan.id + '/tasks/research-' + date + '-' + n + '/complete',
        { actualMinutes: 10 },
      );
    }
    stage = 'historical domain transitions';
    for (const offset of days) {
      instant = Date.parse(shift(today, offset) + 'T09:00:00Z');
      if (offset === 0) instant = Math.min(instant, now - 300000);
      for (let i = 0; i < 5; i++) {
        const actor = actors[i];
        let count =
          offset === 0
            ? [2, 1, 0, 0, 0][i]
            : offset === -3
              ? [3, 2, 1, 0, 0][i]
              : Math.max(0, Math.min(5, offset === -35 ? (i < 2 ? 2 : 1) : 5 - i));
        for (let n = 0; n < count; n++) {
          await complete(actor, shift(today, offset), n);
          if (offset === -3) instant += 1000;
        }
        if (count > 0) {
          const goal = await actor.client.request('/goals', {
            title: 'Synthesize research findings · ' + shift(today, offset),
            scope: 'research',
          });
          await actor.client.patch('/goals/' + goal.id + '/complete', {});
        }
        if (offset === -2 && i === 1) {
          const extra = await actor.client.request('/goals', {
            title: 'Compare methodology notes',
            scope: 'research',
          });
          await actor.client.patch('/goals/' + extra.id + '/complete', {});
        }
        if (offset === -2 && i === 0) {
          const extra = await actor.client.request('/goals', {
            title: 'Review methodology notes',
            scope: 'research',
          });
          await actor.client.patch('/goals/' + extra.id + '/complete', {});
        }
        if (count > 0) {
          const session = await actor.client.request('/focus-sessions/start', {
            sessionId: randomUUID(),
            ownerId: randomUUID(),
            kind: 'focus',
            mode: 'stopwatch',
            targetSeconds: null,
            taskRef: null,
          });
          instant += (offset === 0 ? [120, 60, 0, 0, 0][i] : 300 * (5 - i)) * 1000;
          await actor.client.request(
            '/focus-sessions/' + session.sessionId + '/stop',
            {},
            { record: session },
          );
        }
      }
      for (const id of Object.values(competitions)) await app.get(CompetitionsService).process(id);
    }
    stage = 'finalization and capture';
    console.log('Synthetic research activity generated through domain operations.');
    instant = now;
    for (const [index, actor] of actors.slice(0, 2).entries()) {
      for (let step = 0; step < (index === 0 ? 2 : 1); step++) {
        let structure = await actor.client.request('/roadmap/structure');
        const current = structure.levels.find((level) => level.status === 'current');
        assert.ok(current, 'Current roadmap level required');
        for (const checkpoint of current.checkpoints.filter((cp) => cp.mandatory)) {
          await actor.client.request('/roadmap/commands', {
            revision: structure.revision,
            command: {
              type: 'validate-checkpoint',
              levelId: current.id,
              checkpointIdentity: checkpoint.checkpointIdentity,
              completed: true,
              evidence: 'Synthetic local acceptance research environment and methodology notes.',
            },
          });
          structure = await actor.client.request('/roadmap/structure');
        }
        await actor.client.request('/roadmap/commands', {
          revision: structure.revision,
          command: { type: 'complete-level', levelId: current.id, confirm: true },
        });
      }
    }
    await c.client.request('/competitions/' + competitions.withdrawal + '/withdraw', {});
    for (const id of Object.values(competitions)) await app.get(CompetitionsService).process(id);
    const primaryPlan = plans.get(a.userId).find((p) => p.weekId === sunday(today));
    const details = await a.client.request('/competitions/' + competitions.activeRace);
    assert.equal(details.currentUser.score, 2);
    assert.equal(details.finalized, false);
    const shared = await a.client.request('/competitions/' + competitions.sharedWinners);
    assert.equal(shared.winners.length, 2);
    const unseen = await a.client.request('/notifications');
    if (unseen.items.length > 1)
      await a.client.request('/notifications/' + unseen.items[1]._id + '/read-state', {
        state: 'read',
      });
    await app.get(NotificationDeliveryService).drain(20);
    await app.get(NotificationDeliveryService).drain(20);
    const captured = (await messages()).filter((m) =>
      m.To?.some((t) => t.Address?.endsWith('@social-acceptance.test')),
    );
    assert.ok(
      captured.some((m) => m.Subject?.includes('Friend request')),
      'Friend invitation captured locally',
    );
    assert.ok(
      captured.some((m) => m.Subject?.includes('Competition invitation')),
      'Competition invitation captured locally',
    );
    for (const actor of actors) await actor.client.request('/auth/logout', {});
    const manifest = {
      anchorDate: today,
      seededAt: new Date(now),
      accounts: actors.map(({ alias, name, email, userId, friendCode }) => ({
        alias,
        name,
        email,
        userId,
        friendCode,
      })),
      competitions,
      victoryTask: {
        planId: primaryPlan.id,
        taskId: 'research-' + today + '-2',
        weekId: primaryPlan.weekId,
      },
      capturedEmails: captured.length,
    };
    await db
      .collection('_auth_development')
      .updateOne(
        { _id: 'auth-dev', socialAcceptanceOwner: config.owner },
        { $set: { seedState: 'complete', anchorDate: today, seededAt: new Date(now) } },
      );
    return manifest;
  } catch (error) {
    error.stage = stage;
    throw error;
  } finally {
    await app.close();
    connection.base.now = previous;
  }
}
module.exports = { seed, shift };

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};
const headers = (row) => ({ headers: { 'If-Match': JSON.stringify(row.editVersion) } });
const start = () => ({
  sessionId: randomUUID(),
  ownerId: randomUUID(),
  mode: 'stopwatch',
  kind: 'focus',
  targetSeconds: null,
  taskRef: null,
});
async function snapshot(h) {
  const names = [
    'weekly_plans',
    'goals',
    'roadmap_levels',
    'skill_categories',
    'research_skills',
    'skill_tree_state',
    'supervisors',
    'supervisor_meetings',
    'focus_sessions',
    'xp_transactions',
    'daily_activity',
    'achievements',
    '_application_control',
  ];
  return JSON.stringify(
    await Promise.all(
      names.map((name) => h.connection.collection(name).find().sort({ _id: 1 }).toArray()),
    ),
  );
}
test('Mission 2 timer continuity and database ownership', { timeout: 120000 }, async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('continuity@example.test');
  const timer = ok(await a.client.request('/focus-sessions/start', start()), 201);
  await t.test(
    'logout never pauses a timer; reauthentication recovers the same running session',
    async () => {
      ok(await a.client.request('/auth/logout', {}));
      assert.equal((await a.client.request('/focus-sessions/current')).status, 401);
      await a.client.flow();
      ok(
        await a.client.request('/auth/login', {
          email: 'continuity@example.test',
          password: PASSWORD,
        }),
      );
      assert.equal(
        ok(await a.client.request('/focus-sessions/current')).sessionId,
        timer.sessionId,
      );
      assert.equal(ok(await a.client.request('/focus-sessions/current')).state, 'running');
    },
  );
  await t.test(
    'expired authentication leaves the authoritative interval running beyond inactivity and browser absence',
    async () => {
      h.clock.advance(8 * 86400000);
      assert.equal((await a.client.request('/focus-sessions/current')).status, 401);
      const stored = await h.connection
        .collection('focus_sessions')
        .findOne({ sessionId: timer.sessionId, userId: new Types.ObjectId(a.context.userId) });
      assert.equal(stored.state, 'running');
      await a.client.flow();
      ok(
        await a.client.request('/auth/login', {
          email: 'continuity@example.test',
          password: PASSWORD,
        }),
      );
      const recovered = ok(await a.client.request('/focus-sessions/current'));
      assert.equal(recovered.state, 'running');
      assert.ok(recovered.elapsedMilliseconds >= 8 * 86400000);
    },
  );
  await t.test(
    'active-slot uniqueness is per user across workspace IDs; foreign current/history stays scoped',
    async () => {
      const row = await h.connection
        .collection('focus_sessions')
        .findOne({ sessionId: timer.sessionId });
      delete row._id;
      await assert.rejects(
        h.connection
          .collection('focus_sessions')
          .insertOne({ ...row, workspaceId: new Types.ObjectId(), sessionId: randomUUID() }),
        (e) => e.code === 11000,
      );
      const b = await h.actor('continuity-b@example.test');
      assert.equal(ok(await b.client.request('/focus-sessions/current')), null);
      assert.equal(
        (await b.client.request('/focus-sessions/' + timer.sessionId + '/application-preview'))
          .status,
        404,
      );
      assert.equal(
        (
          await b.client.request('/focus-sessions/start', {
            ...start(),
            workspaceId: a.context.workspaceId,
          })
        ).status,
        400,
      );
    },
  );
  await t.test(
    'discard is explicit, preserves measured history and permanently prevents duration application',
    async () => {
      const current = ok(await a.client.request('/focus-sessions/current'));
      const discarded = ok(
        await a.client.request(
          '/focus-sessions/' + current.sessionId + '/discard',
          {},
          headers(current),
        ),
        201,
      );
      assert.equal(discarded.state, 'stopped');
      assert.ok(discarded.discardedAt);
      assert.equal(
        (
          await a.client.request(
            '/focus-sessions/' + current.sessionId + '/apply-time',
            { confirm: true, effectiveMinutes: 1 },
            headers(discarded),
          )
        ).status,
        409,
      );
      assert.equal(ok(await a.client.request('/focus-sessions/current')), null);
    },
  );
});
test(
  'Mission 2 actual restore and activity writes revalidate authority transactionally',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    for (const operation of ['activity', 'restore'])
      for (const revocation of ['session', 'membership', 'account', 'credential'])
        await t.test(
          operation + ' versus committed ' + revocation + ' revocation uses deterministic fences',
          async () => {
            const a = await h.actor(operation + '-' + revocation + '-race@example.test');
            let plan;
            if (operation === 'activity') {
              const p = ok(
                await a.client.request('/weekly-plans/planning/preview', {
                  kind: 'create-plan',
                  requestId: randomUUID(),
                  date: '2026-11-29',
                  plan: {
                    title: 'Race',
                    tasks: [
                      {
                        id: 'task',
                        title: 'Read',
                        date: '2026-11-29',
                        estimatedMinutes: 15,
                        xpReward: 5,
                      },
                    ],
                  },
                }),
              );
              plan = ok(
                await a.client.request('/weekly-plans/planning/confirm', {
                  command: p.command,
                  digest: p.digest,
                  revision: p.revision,
                }),
                201,
              ).plans[0];
            }
            const backup = h.get(
              'modules/backup/business/services/backup.service',
              'BackupService',
            );
            const file = await backup.export(a.context),
              preview = await backup.preview(file, a.context),
              before = await snapshot(h);
            let entered, release;
            const waiting = new Promise((r) => {
                entered = r;
              }),
              gate = new Promise((r) => {
                release = r;
              });
            let first = true;
            const original = h.users.fence.bind(h.users);
            h.users.fence = async (...args) => {
              if (first) {
                first = false;
                entered();
                await gate;
              }
              return original(...args);
            };
            const work =
              operation === 'restore'
                ? backup.restore(
                    { backup: file, ...preview, confirmation: 'REPLACE ALL DATA' },
                    a.context,
                  )
                : h
                    .get(
                      'modules/weekly-plans/business/services/task-progress.service',
                      'TaskProgressService',
                    )
                    .change(plan.id, 'task', 'complete', undefined, a.context);
            const outcome = work.then(
              () => ({ ok: true }),
              (error) => ({ error }),
            );
            try {
              await waiting;
              if (revocation === 'session')
                await h
                  .get('modules/auth/business/services/session.service', 'SessionService')
                  .logout(a.context.identity);
              if (revocation === 'credential')
                await h.repo.transaction(async (s) => {
                  const user = await h.users.byId(a.context.userId, s);
                  await h.users.changeCredentialVersion(user, s);
                });
              if (revocation === 'account')
                await h.repo.transaction((s) =>
                  h.users.disable(new Types.ObjectId(a.context.userId), s),
                );
              if (revocation === 'membership')
                await h.repo.transaction((s) =>
                  h
                    .get(
                      'modules/workspaces/persistence/repositories/workspaces.repository',
                      'WorkspacesRepository',
                    )
                    .memberships.updateOne(
                      { workspaceId: a.context.workspaceId, userId: a.context.userId },
                      { $set: { status: 'INACTIVE' } },
                      { session: s },
                    ),
                );
            } finally {
              release();
              h.users.fence = original;
            }
            assert.equal(
              (await outcome).error?.getStatus(),
              revocation === 'membership' ? 403 : 401,
            );
            assert.equal(await snapshot(h), before);
          },
        );
    await t.test(
      'failure after all replacement writes rolls back research records, identities and revision',
      async () => {
        const a = await h.actor('rollback-restore@example.test');
        const service = h.get('modules/backup/business/services/backup.service', 'BackupService'),
          repo = h.get(
            'modules/backup/persistence/repositories/backup.repository',
            'BackupRepository',
          );
        const file = await service.export(a.context),
          preview = await service.preview(file, a.context),
          before = await snapshot(h),
          original = repo.replace.bind(repo);
        repo.replace = async (...args) => {
          await original(...args);
          throw new Error('Injected after replacement');
        };
        try {
          await assert.rejects(
            service.restore(
              { backup: file, ...preview, confirmation: 'REPLACE ALL DATA' },
              a.context,
            ),
            /Injected after replacement/,
          );
        } finally {
          repo.replace = original;
        }
        assert.equal(await snapshot(h), before);
      },
    );
  },
);

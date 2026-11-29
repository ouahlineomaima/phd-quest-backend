const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};
const version = (row) => ({ headers: { 'If-Match': JSON.stringify(row.editVersion) } });
async function createPlan(actor) {
  const preview = ok(
    await actor.client.request('/weekly-plans/planning/preview', {
      kind: 'create-plan',
      requestId: randomUUID(),
      date: '2026-11-29',
      plan: {
        title: 'Synthetic activity',
        tasks: [
          {
            id: 'shared-task',
            title: 'Read paper',
            date: '2026-11-29',
            estimatedMinutes: 30,
            xpReward: 10,
          },
        ],
      },
    }),
  );
  return ok(
    await actor.client.request('/weekly-plans/planning/confirm', {
      command: preview.command,
      revision: preview.revision,
      digest: preview.digest,
    }),
    201,
  ).plans[0];
}
test(
  'Mission 2 activity isolation and complete core operations',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('m2-a@example.test'),
      b = await h.actor('m2-b@example.test');
    const pa = await createPlan(a),
      pb = await createPlan(b);
    const start = () => ({
      sessionId: randomUUID(),
      ownerId: randomUUID(),
      mode: 'stopwatch',
      kind: 'focus',
      targetSeconds: null,
      taskRef: '2026-11-29:shared-task',
    });
    let ta, tb;
    await t.test(
      'separate users run timers simultaneously; same user concurrent starts have one winner',
      async () => {
        const rs = await Promise.all([
          a.client.request('/focus-sessions/start', start()),
          a.client.request('/focus-sessions/start', start()),
        ]);
        assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409], JSON.stringify(rs));
        ta = rs.find((r) => r.status === 201).body;
        tb = ok(await b.client.request('/focus-sessions/start', start()), 201);
        assert.notEqual(ta.sessionId, tb.sessionId);
        assert.equal(ok(await a.client.request('/focus-sessions/current')).sessionId, ta.sessionId);
        assert.equal(ok(await b.client.request('/focus-sessions/current')).sessionId, tb.sessionId);
        assert.equal('workspaceId' in ta, false);
        assert.equal('userId' in ta, false);
        for (const action of ['pause', 'resume', 'stop', 'discard', 'apply-time'])
          assert.equal(
            (
              await a.client.request(
                '/focus-sessions/' + tb.sessionId + '/' + action,
                action === 'apply-time' ? { confirm: true } : { ownerId: randomUUID() },
                version(tb),
              )
            ).status,
            404,
          );
      },
    );
    await t.test(
      'duration application is exactly once and task completion/reopening preserves immutable XP',
      async () => {
        // Owned fixture anchors model elapsed time without waiting or changing the auth clock.
        const now = h.clock.now();
        await h.connection.collection('focus_sessions').updateOne(
          {
            sessionId: ta.sessionId,
            userId: new Types.ObjectId(a.context.userId),
            workspaceId: new Types.ObjectId(a.context.workspaceId),
          },
          {
            $set: {
              startedAt: new Date(now - 120000),
              intervalStartedAt: new Date(now - 120000),
              lastHeartbeatAt: new Date(now - 120000),
            },
          },
        );
        ta = ok(
          await a.client.request('/focus-sessions/' + ta.sessionId + '/stop', {}, version(ta)),
          201,
        );
        assert.ok(ta.focusedSeconds >= 120);
        const apply = () =>
          a.client.request(
            '/focus-sessions/' + ta.sessionId + '/apply-time',
            { confirm: true, effectiveMinutes: 2, expectedActualMinutes: 0 },
            version(ta),
          );
        const applied = await Promise.all([apply(), apply()]);
        for (const r of applied) ok(r, 201);
        let p = ok(await a.client.request('/weekly-plans/' + pa.id));
        assert.equal(p.tasks[0].actualMinutes, 2);
        assert.equal(
          ok(await b.client.request('/weekly-plans/' + pb.id)).tasks[0].actualMinutes,
          0,
        );
        const complete = () =>
          a.client.request(
            '/weekly-plans/' + pa.id + '/tasks/shared-task/complete',
            {},
            { method: 'PATCH' },
          );
        const cs = await Promise.all([complete(), complete()]);
        assert.equal(
          cs.reduce((sum, r) => sum + ok(r).xpAwarded, 0),
          10,
        );
        ok(
          await a.client.request(
            '/weekly-plans/' + pa.id + '/tasks/shared-task/reopen',
            {},
            { method: 'PATCH' },
          ),
        );
        assert.equal(ok(await complete()).xpAwarded, 0);
        const ga = ok(await a.client.request('/gamification/summary')),
          gb = ok(await b.client.request('/gamification/summary'));
        assert.equal(ga.totalXp, 10);
        assert.equal(gb.totalXp, 0);
        assert.equal(ga.todayActivity.taskCompletionCount, 2);
        assert.equal(gb.todayActivity.taskCompletionCount, 0);
        assert.equal(ga.currentStreak, 1);
        assert.equal(gb.currentStreak, 0);
        assert.ok(
          ok(await a.client.request('/achievements')).some(
            (r) => r.code === 'first_task' && r.unlockedAt,
          ),
        );
        assert.equal(
          ok(await b.client.request('/achievements')).some(
            (r) => r.code === 'first_task' && r.unlockedAt,
          ),
          false,
        );
      },
    );
    await t.test(
      'scoped export/restore remaps roots and sessions, retains history, pauses active timers and preserves B',
      async () => {
        const snapshot = async (actor) =>
          JSON.stringify(
            await h.connection
              .collection('_application_control')
              .findOne({ workspaceId: new Types.ObjectId(actor.context.workspaceId) }),
          );
        const bBefore = await snapshot(b),
          bPlanBefore = JSON.stringify(ok(await b.client.request('/weekly-plans/' + pb.id)));
        const file = ok(await a.client.request('/backup/export'));
        assert.equal(file.schemaVersion, 1);
        assert.equal(file.data.xpTransactions.length, 1);
        for (const rows of Object.values(file.data))
          for (const row of rows) {
            assert.equal(row.userId, undefined);
            assert.equal(row.workspaceId, undefined);
          }
        assert.equal(JSON.stringify(file).includes('auth_sessions'), false);
        const preview = ok(await a.client.request('/backup/preview', { backup: file }), 201);
        assert.equal(
          (
            await b.client.request('/backup/import', {
              backup: file,
              confirmation: 'REPLACE ALL DATA',
              digest: preview.digest,
              revision: preview.revision,
            })
          ).status,
          409,
        );
        const request = {
          backup: file,
          confirmation: 'REPLACE ALL DATA',
          digest: preview.digest,
          revision: preview.revision,
        };
        ok(await a.client.request('/backup/import', request), 201);
        assert.equal((await a.client.request('/backup/import', request)).status, 409);
        const restored = ok(await a.client.request('/backup/export'));
        assert.notEqual(restored.data.weeklyPlans[0].id, pa.id);
        assert.notEqual(restored.data.focusSessions[0].sessionId, ta.sessionId);
        assert.equal(
          restored.data.xpTransactions[0].metadata.planId,
          restored.data.weeklyPlans[0].id,
        );
        assert.equal(
          restored.data.dailyActivity[0].events[0].planId,
          restored.data.weeklyPlans[0].id,
        );
        assert.equal(
          restored.data.xpTransactions[0].awardedAt,
          file.data.xpTransactions[0].awardedAt,
        );
        assert.equal(await snapshot(b), bBefore);
        assert.equal(
          JSON.stringify(ok(await b.client.request('/weekly-plans/' + pb.id))),
          bPlanBefore,
        );
        // Import the identical original into B using B's independently issued proof.
        const bp = ok(await b.client.request('/backup/preview', { backup: file }), 201);
        ok(
          await b.client.request('/backup/import', {
            ...request,
            digest: bp.digest,
            revision: bp.revision,
          }),
          201,
        );
        const bf = ok(await b.client.request('/backup/export'));
        assert.notEqual(bf.data.weeklyPlans[0].id, restored.data.weeklyPlans[0].id);
        assert.equal(ok(await b.client.request('/gamification/summary')).totalXp, 10);
        const active = ok(await a.client.request('/focus-sessions/start', start()), 201);
        const live = ok(await a.client.request('/backup/export'));
        const lp = ok(await a.client.request('/backup/preview', { backup: live }), 201);
        ok(
          await a.client.request('/backup/import', {
            backup: live,
            confirmation: 'REPLACE ALL DATA',
            digest: lp.digest,
            revision: lp.revision,
          }),
          201,
        );
        const paused = ok(await a.client.request('/focus-sessions/current'));
        assert.equal(paused.state, 'paused');
        assert.notEqual(paused.sessionId, active.sessionId);
      },
    );
  },
);
module.exports = { createPlan, ok, version };

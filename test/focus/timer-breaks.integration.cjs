const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto');
const { Types } = require('mongoose'),
  { getConnectionToken } = require('@nestjs/mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const {
  RESTORE_CONFIRMATION,
} = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');
const version = (row) => ({ headers: { 'If-Match': JSON.stringify(row.editVersion) } });
test(
  'embedded and standalone break lifecycle, persistence, ownership and backup compatibility',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    h.clock.instant = Date.now() - 2 * 86400000;
    let restarted;
    try {
      const a = await h.actor('breaks-a@example.test'),
        b = await h.actor('breaks-b@example.test');
      const request = async (actor, path, body, options, status) => {
        const r = await actor.client.request(path, body, options);
        if (status !== undefined) assert.equal(r.status, status, JSON.stringify(r.body));
        else assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r.body));
        return r.body;
      };
      const call = (path, body, record, status) =>
        request(a, path, body, record ? version(record) : undefined, status);
      const current = () => call('/focus-sessions/current');
      const root = (row, action, owner = true) =>
        call(
          '/focus-sessions/' + row.sessionId + '/' + action,
          owner ? { ownerId: randomUUID() } : {},
          row,
        );
      const start = (
        kind = 'focus',
        mode = 'countdown',
        taskRef = '2026-12-06:read',
        targetSeconds = 1500,
      ) =>
        call('/focus-sessions/start', {
          sessionId: randomUUID(),
          ownerId: randomUUID(),
          kind,
          mode,
          taskRef,
          targetSeconds,
        });
      const begin = (row, minutes = 5, id = randomUUID()) =>
        call(
          '/focus-sessions/' + row.sessionId + '/breaks',
          { breakId: id, targetSeconds: minutes * 60 },
          row,
        );
      const act = (row, action, id = row.break.breakId) =>
        call('/focus-sessions/' + row.sessionId + '/breaks/' + id + '/' + action, {}, row);
      const restore = async (file) => {
        const p = await call('/backup/preview', { backup: file });
        return call('/backup/import', {
          backup: file,
          digest: p.digest,
          revision: p.revision,
          confirmation: RESTORE_CONFIRMATION,
        });
      };
      await call('/research/initialization', {});
      const p = await call('/weekly-plans/planning/preview', {
        requestId: randomUUID(),
        kind: 'create-plan',
        date: '2026-12-06',
        plan: {
          title: 'Break lifecycle evidence',
          tasks: [
            {
              id: 'read',
              title: 'Read research evidence',
              date: '2026-12-06',
              estimatedMinutes: 30,
              xpReward: 0,
              priority: 'medium',
              isOptional: false,
              deliverable: 'Notes',
            },
          ],
        },
      });
      await call('/weekly-plans/planning/confirm', {
        command: p.command,
        digest: p.digest,
        revision: p.revision,
      });
      const baseline = await call('/backup/export');
      let focus, firstId, stale, pausedExport;
      await t.test(
        'running Focus suspends atomically with fractional milliseconds and one reserved slot',
        async () => {
          focus = await start();
          h.clock.advance(1250);
          const original = focus;
          focus = await begin(focus);
          firstId = focus.break.breakId;
          stale = original;
          assert.equal(focus.state, 'paused');
          assert.equal(focus.confirmedMilliseconds, 1250);
          assert.equal(focus.targetSeconds, 1500);
          assert.equal(focus.taskRef, original.taskRef);
          assert.equal(focus.sessionId, original.sessionId);
          assert.equal(focus.activeSlot, 'workspace');
          assert.equal((await call('/focus-sessions')).total, 0);
          const early = await act(focus, 'reconcile');
          assert.equal(early.editVersion, focus.editVersion);
          assert.equal(early.break.state, 'running');
          const again = await call(
            '/focus-sessions/' + focus.sessionId + '/breaks',
            { breakId: firstId, targetSeconds: 300 },
            original,
          );
          assert.equal(again.editVersion, focus.editVersion);
          await call(
            '/focus-sessions/' + focus.sessionId + '/breaks',
            { breakId: randomUUID(), targetSeconds: 300 },
            focus,
            409,
          );
          await call(
            '/focus-sessions/start',
            {
              sessionId: randomUUID(),
              ownerId: randomUUID(),
              kind: 'focus',
              mode: 'stopwatch',
              targetSeconds: null,
              taskRef: null,
            },
            null,
            409,
          );
          for (const action of ['resume', 'stop', 'discard'])
            await call(
              '/focus-sessions/' + focus.sessionId + '/' + action,
              { ownerId: randomUUID() },
              focus,
              409,
            );
          for (const targetSeconds of [301, 600])
            await call(
              '/focus-sessions/' + focus.sessionId + '/breaks',
              { breakId: randomUUID(), targetSeconds },
              focus,
              400,
            );
          await request(
            b,
            '/focus-sessions/' + focus.sessionId + '/breaks',
            { breakId: randomUUID(), targetSeconds: 300 },
            version(focus),
            404,
          );
          const raw = await h.connection
            .collection('focus_sessions')
            .findOne({ sessionId: focus.sessionId });
          delete raw._id;
          await assert.rejects(
            h.connection
              .collection('focus_sessions')
              .insertOne({ ...raw, sessionId: randomUUID(), workspaceId: new Types.ObjectId() }),
            (e) => e.code === 11000,
          );
        },
      );
      await t.test(
        'break pause/resume excludes paused time and survives a backend restart',
        async () => {
          h.clock.advance(100050);
          focus = await act(focus, 'pause');
          assert.equal(focus.break.confirmedMilliseconds, 100050);
          pausedExport = await call('/backup/export');
          h.clock.advance(600000);
          assert.equal((await current()).break.elapsedMilliseconds, 100050);
          await h.app.close();
          restarted = await createAuthApplication(h.env, h.clock, false);
          await restarted.listen(0, '127.0.0.1');
          h.app = restarted;
          h.connection = restarted.get(getConnectionToken());
          h.writer = h.get('database/research-write.service', 'ResearchWriteService');
          h.connection.base.now = () => h.clock.now();
          a.client.base = await restarted.getUrl();
          b.client.base = a.client.base;
          const recovered = await current();
          assert.equal(recovered.sessionId, focus.sessionId);
          assert.equal(recovered.break.breakId, firstId);
          assert.equal(recovered.break.state, 'paused');
          assert.equal(recovered.confirmedMilliseconds, 1250);
          focus = await act(recovered, 'resume');
          h.clock.advance(199950);
        },
      );
      await t.test(
        'natural expiry is a read-only projection; finalization and notification claims are idempotent',
        async () => {
          const rawBefore = await h.connection
            .collection('focus_sessions')
            .findOne({ sessionId: focus.sessionId });
          focus = await current();
          assert.equal(focus.break.state, 'stopped');
          assert.equal(focus.break.needsFinalization, true);
          assert.equal(focus.break.elapsedMilliseconds, 300000);
          assert.equal(focus.state, 'paused');
          assert.deepEqual(
            await h.connection.collection('focus_sessions').findOne({ sessionId: focus.sessionId }),
            rawBefore,
          );
          await call(
            '/focus-sessions/' + focus.sessionId + '/breaks/' + firstId + '/end',
            {},
            stale,
            409,
          );
          focus = await act(focus, 'reconcile');
          assert.equal((await act(focus, 'reconcile')).editVersion, focus.editVersion);
          assert.equal(focus.confirmedMilliseconds, 1250);
          assert.equal(focus.break.needsFinalization, false);
          const claims = await Promise.all([act(focus, 'notice'), act(focus, 'notice')]);
          assert.equal(claims.filter((r) => r.announce).length, 1);
          focus = claims.find((r) => r.announce).session;
          const fresh = await current();
          assert.ok(fresh.break.notifiedAt);
          assert.equal((await act(fresh, 'notice')).announce, false);
          focus = await root(fresh, 'resume');
          h.clock.advance(1500);
          const late = await call(
            '/focus-sessions/' + focus.sessionId + '/breaks/' + firstId + '/end',
            {},
            stale,
          );
          assert.equal(late.state, 'running');
          focus = await root(await current(), 'pause');
          assert.equal(focus.confirmedMilliseconds, 2750);
        },
      );
      await t.test(
        'paused Focus, concurrent starts, replacement identities and manual endings stay safe',
        async () => {
          const before = focus;
          const starts = await Promise.all([
            a.client.request(
              '/focus-sessions/' + focus.sessionId + '/breaks',
              { breakId: randomUUID(), targetSeconds: 900 },
              version(focus),
            ),
            a.client.request(
              '/focus-sessions/' + focus.sessionId + '/breaks',
              { breakId: randomUUID(), targetSeconds: 900 },
              version(focus),
            ),
          ]);
          assert.deepEqual(starts.map((r) => r.status).sort(), [201, 409]);
          focus = starts.find((r) => r.status === 201).body;
          assert.equal(focus.confirmedMilliseconds, 2750);
          await call(
            '/focus-sessions/' + focus.sessionId + '/breaks/' + firstId + '/end',
            {},
            before,
            409,
          );
          h.clock.advance(1000);
          focus = await act(focus, 'end');
          assert.equal(focus.state, 'paused');
          assert.equal(focus.confirmedMilliseconds, 2750);
          focus = await root(focus, 'resume');
          h.clock.advance(60000);
          focus = await root(await current(), 'stop');
          assert.equal(focus.focusedSeconds, 62);
          assert.equal(focus.confirmedMilliseconds, 62750);
          assert.equal((await call('/focus-sessions')).total, 1);
          const preview = await call('/focus-sessions/' + focus.sessionId + '/application-preview');
          const applied = await Promise.all([
            call(
              '/focus-sessions/' + focus.sessionId + '/apply-time',
              { confirm: true, effectiveMinutes: 2, expectedActualMinutes: 0 },
              preview.session,
            ),
            call(
              '/focus-sessions/' + focus.sessionId + '/apply-time',
              { confirm: true, effectiveMinutes: 2, expectedActualMinutes: 0 },
              preview.session,
            ),
          ]);
          assert.ok(applied.every((r) => r.appliedMinutes === 2));
          assert.equal(
            (await call('/focus-sessions/' + focus.sessionId + '/application-preview')).task
              .manualActualMinutes,
            2,
          );
          const saved = await call('/backup/export');
          assert.deepEqual(saved.data.xpTransactions, baseline.data.xpTransactions);
          assert.deepEqual(saved.data.dailyActivity, baseline.data.dailyActivity);
        },
      );
      await t.test(
        'new standalone breaks finish naturally; legacy manual breaks remain unchanged',
        async () => {
          const summary = await call('/focus-sessions/summary');
          let value = await start('break', 'countdown', null, 300);
          assert.equal(value.breakPolicy, 'target');
          h.clock.advance(310000);
          value = await current();
          assert.equal(value.standaloneBreak.elapsedMilliseconds, 300000);
          assert.equal(value.standaloneBreak.needsFinalization, true);
          value = await root(value, 'reconcile', false);
          assert.equal(value.focusedSeconds, 300);
          assert.equal(value.state, 'stopped');
          assert.equal(await current(), null);
          assert.equal(
            (
              await call(
                '/focus-sessions/' + value.sessionId + '/breaks/' + value.sessionId + '/notice',
                {},
                value,
              )
            ).announce,
            true,
          );
          let legacy = await start('break', 'countdown', null, 300);
          await h.writer.run(a.context, ['FOCUS_MANAGE'], (s) =>
            h.connection.collection('focus_sessions').updateOne(
              {
                sessionId: legacy.sessionId,
                workspaceId: new Types.ObjectId(a.context.workspaceId),
              },
              { $unset: { breakPolicy: 1 } },
              { session: s },
            ),
          );
          h.clock.advance(900000);
          legacy = await current();
          assert.equal(legacy.state, 'running');
          assert.equal(legacy.elapsedMilliseconds, 900000);
          assert.equal(legacy.standaloneBreak, undefined);
          await root(legacy, 'stop');
          assert.deepEqual(await call('/focus-sessions/summary'), summary);
          assert.equal((await call('/focus-sessions')).total, 1);
        },
      );
      let pairBackup;
      await t.test(
        'strict backups reject invalid embedded metadata and restore unfinished pairs paused',
        async () => {
          let value = await start('focus', 'stopwatch', null, null);
          h.clock.advance(1501);
          value = await begin(value, 15);
          h.clock.advance(20500);
          pairBackup = await call('/backup/export');
          for (const change of [
            (r) => (r.break.targetSeconds = 600),
            (r) => (r.break.taskRef = '2026-12-06:read'),
            (r) => (r.state = 'running'),
            (r) => (r.break.notifiedAt = pairBackup.exportedAt),
            (r) => (r.break.confirmedMilliseconds = 900001),
          ]) {
            const invalid = structuredClone(pairBackup);
            change(invalid.data.focusSessions.find((r) => r.sessionId === value.sessionId));
            await call('/backup/preview', { backup: invalid }, null, 400);
          }
          const oldVersion = value.editVersion;
          await restore(pairBackup);
          value = await current();
          assert.equal(value.state, 'paused');
          assert.equal(value.confirmedMilliseconds, 1501);
          assert.equal(value.break.state, 'paused');
          assert.equal(value.break.confirmedMilliseconds, 20500);
          assert.notEqual(value.editVersion, oldVersion);
          h.clock.advance(3600000);
          assert.equal((await current()).break.elapsedMilliseconds, 20500);
          await call(
            '/focus-sessions/' + value.sessionId + '/breaks/' + value.break.breakId + '/resume',
            {},
            { ...value, editVersion: oldVersion },
            409,
          );
          value = await act(value, 'resume');
          h.clock.advance(900000);
          const expired = await call('/backup/export');
          await restore(expired);
          value = await current();
          assert.equal(value.break.state, 'stopped');
          assert.equal(value.break.elapsedMilliseconds, 900000);
          assert.equal(value.confirmedMilliseconds, 1501);
          await root(value, 'stop');
        },
      );
      await t.test(
        'standalone restore freezes remaining time and the updated reader accepts old V1/V2 backups',
        async () => {
          await start('break', 'countdown', null, 900);
          h.clock.advance(12000);
          const file = await call('/backup/export');
          await restore(file);
          const value = await current();
          assert.equal(value.state, 'paused');
          assert.equal(value.confirmedMilliseconds, 12000);
          h.clock.advance(3600000);
          assert.equal((await current()).standaloneBreak.elapsedMilliseconds, 12000);
          await root(value, 'stop');
          await restore(baseline);
          assert.equal(await current(), null);
          const v1 = structuredClone(baseline);
          v1.schemaVersion = 1;
          delete v1.data.roadmapState;
          delete v1.counts.roadmapState;
          for (const level of v1.data.roadmapLevels)
            for (const field of ['phase', 'yearId', 'order']) delete level[field];
          await restore(v1);
          assert.equal(await current(), null);
          assert.ok((await call('/backup/export')).data.weeklyPlans.length);
        },
      );
      await t.test('restore preserves the cross-workspace active-slot exclusion', async () => {
        const own = new Types.ObjectId(a.context.userId),
          foreign = {
            userId: own,
            workspaceId: new Types.ObjectId(),
            sessionId: randomUUID(),
            activeSlot: 'workspace',
            kind: 'focus',
            state: 'paused',
          };
        await h.connection.collection('focus_sessions').insertOne(foreign);
        const before = await call('/backup/export'),
          p = await call('/backup/preview', { backup: pairBackup });
        await call(
          '/backup/import',
          {
            backup: pairBackup,
            digest: p.digest,
            revision: p.revision,
            confirmation: RESTORE_CONFIRMATION,
          },
          null,
          409,
        );
        assert.deepEqual((await call('/backup/export')).data, before.data);
        await h.connection.collection('focus_sessions').deleteOne({ sessionId: foreign.sessionId });
      });
      assert.ok(pausedExport.data.focusSessions.some((r) => r.break));
    } finally {
      if (restarted) await restarted.close();
      await h.close();
    }
  },
);

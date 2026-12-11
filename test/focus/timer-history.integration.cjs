const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { Types } = require('mongoose');
test(
  'scoped history filters precede pagination; literal search, clamping and corrected application preserve measured time',
  { timeout: 120000 },
  async () => {
    const h = await coreHarness();
    try {
      const a = await h.actor('focus-review09@example.test'),
        b = await h.actor('focus-private09@example.test');
      const request = async (actor, path, body, options) => {
        const response = await actor.client.request(path, body, options);
        assert.ok(response.status >= 200 && response.status < 300, JSON.stringify(response));
        return response.body;
      };
      await request(a, '/research/initialization', {});
      const preview = await request(a, '/weekly-plans/planning/preview', {
        kind: 'create-plan',
        requestId: randomUUID(),
        date: '2026-12-06',
        plan: {
          title: 'History fixtures',
          tasks: [
            {
              id: 'read',
              title: 'Review [research]',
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
      const result = await request(a, '/weekly-plans/planning/confirm', {
        command: preview.command,
        revision: preview.revision,
        digest: preview.digest,
      });
      const repo = h.get(
        'modules/focus-sessions/persistence/repositories/focus-sessions.repository',
        'FocusSessionsRepository',
      );
      const endedAt = new Date(h.clock.now().getTime() - 120000);
      const rows = [];
      const timerFields = (end, seconds) => ({
        confirmedMilliseconds: seconds * 1000,
        intervalStartedAt: null,
        lastHeartbeatAt: end,
        leaseUntil: null,
        activityUntil: null,
        ownerId: null,
        ownerToken: null,
        heartbeatSequence: 0,
        recovered: false,
        timerPolicy: 'manual',
        createdAt: new Date(end.getTime() - seconds * 1000),
        updatedAt: h.clock.now(),
      });
      await h.writer.run(a.context, ['FOCUS_MANAGE', 'PLAN_UPDATE'], async (session) => {
        for (let i = 0; i < 32; i++) {
          const type = i % 4;
          rows.push(
            await repo.insert(
              {
                ...timerFields(new Date(endedAt.getTime() - i * 1000), 65),
                sessionId: randomUUID(),
                mode: i % 2 ? 'stopwatch' : 'countdown',
                targetSeconds: i % 2 ? null : 60,
                kind: 'focus',
                state: 'stopped',
                timerPolicy: 'manual',
                editVersion: randomUUID(),
                startedAt: new Date(endedAt - 65000 - i * 1000),
                endedAt: new Date(endedAt.getTime() - i * 1000),
                focusedSeconds: 65,
                confirmedMilliseconds: 65000,
                taskRef: type === 0 || type === 2 ? '2026-12-06:read' : null,
                taskTitle: type === 0 || type === 2 ? 'Review [research]' : null,
                completionType: i % 2 ? 'stopped-early' : 'target-reached',
                appliedAt: type === 0 ? endedAt : null,
                ...(type === 3 ? { discardedAt: endedAt } : {}),
                appliedMinutes: type === 0 ? 1 : 0,
                ...(type === 0
                  ? {
                      applicationMode: 'task-actual',
                      effectiveSeconds: 60,
                      actualMinutesBefore: Math.floor(i / 4),
                      actualMinutesAfter: Math.floor(i / 4) + 1,
                    }
                  : {}),
              },
              session,
              a.context,
            ),
          );
        }
        await h.connection.collection('weekly_plans').updateOne(
          {
            _id: new Types.ObjectId(result.plans[0].id),
            workspaceId: new Types.ObjectId(a.context.workspaceId),
          },
          { $set: { 'tasks.0.actualMinutes': 8 } },
          { session },
        );
        await repo.insert(
          {
            ...timerFields(endedAt, 300),
            completionType: 'target-reached',
            sessionId: randomUUID(),
            mode: 'countdown',
            targetSeconds: 300,
            kind: 'break',
            state: 'stopped',
            startedAt: new Date(endedAt - 300000),
            endedAt,
            focusedSeconds: 300,
          },
          session,
          a.context,
        );
        // Mongoose initializes updatedAt from an explicitly historical createdAt on insert.
        await h.connection
          .collection('focus_sessions')
          .updateMany(
            { workspaceId: new Types.ObjectId(a.context.workspaceId) },
            { $set: { updatedAt: h.clock.now() } },
            { session },
          );
      });
      await h.writer.run(b.context, ['FOCUS_MANAGE'], (s) =>
        repo.insert(
          {
            sessionId: randomUUID(),
            mode: 'stopwatch',
            startedAt: new Date(endedAt - 65000),
            endedAt,
            focusedSeconds: 65,
            taskTitle: 'Review [research]',
          },
          s,
          b.context,
        ),
      );
      const before = (await request(a, '/backup/export')).data;
      const measuredBefore = await request(a, '/focus-sessions/summary');
      const all = await request(a, '/focus-sessions');
      assert.equal(all.total, 32);
      assert.equal(all.limit, 10);
      assert.equal(all.items.length, 10);
      assert.deepEqual(
        all.items.map((r) => r.sessionId),
        rows.slice(0, 10).map((r) => r.sessionId),
      );
      for (const size of [10, 20, 50]) {
        const page = await request(a, '/focus-sessions?limit=' + size + '&page=999');
        assert.equal(page.page, Math.ceil(32 / size));
        assert.equal(page.items.length, 32 - (page.page - 1) * size);
      }
      assert.equal((await request(a, '/focus-sessions?status=saved')).total, 16);
      assert.equal((await request(a, '/focus-sessions?status=applied')).total, 8);
      assert.equal((await request(a, '/focus-sessions?status=discarded')).total, 8);
      assert.equal((await request(a, '/focus-sessions?source=independent')).total, 16);
      assert.equal((await request(a, '/focus-sessions?source=linked&status=saved')).total, 8);
      assert.equal(
        (await request(a, '/focus-sessions?search=' + encodeURIComponent('[research]'))).total,
        16,
      );
      assert.equal(
        (await request(a, '/focus-sessions?search=' + encodeURIComponent('.*'))).total,
        0,
      );
      for (const query of [
        'status=unknown',
        'source=unknown',
        'limit=51',
        'search=' + 'x'.repeat(161),
      ])
        assert.equal((await a.client.request('/focus-sessions?' + query)).status, 400);
      assert.deepEqual(
        (await request(a, '/backup/export')).data,
        before,
        'Filtered reads preserve every saved record',
      );
      const target = rows[2],
        path = '/focus-sessions/' + target.sessionId;
      const original = await request(a, path + '/application-preview');
      await request(
        a,
        path + '/correction',
        { effectiveMinutes: 2 },
        { headers: { 'If-Match': JSON.stringify(original.session.editVersion) } },
      );
      const corrected = await request(a, path + '/application-preview');
      assert.equal(corrected.session.focusedSeconds, 65);
      assert.equal(corrected.session.effectiveSeconds, 120);
      const apply = () =>
        request(
          a,
          path + '/apply-time',
          { confirm: true, effectiveMinutes: 2, expectedActualMinutes: 8 },
          { headers: { 'If-Match': JSON.stringify(corrected.session.editVersion) } },
        );
      await Promise.all([apply(), apply()]);
      const final = await request(a, path + '/application-preview');
      assert.equal(final.task.manualActualMinutes, 10);
      assert.equal(final.session.focusedSeconds, 65);
      const after = (await request(a, '/backup/export')).data;
      assert.deepEqual(after.xpTransactions, before.xpTransactions);
      assert.deepEqual(after.dailyActivity, before.dailyActivity);
      assert.deepEqual(
        await request(a, '/focus-sessions/summary'),
        measuredBefore,
        'Corrections/application never rewrite measured statistics',
      );
    } finally {
      await h.close();
    }
  },
);

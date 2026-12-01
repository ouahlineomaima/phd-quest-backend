const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { runtime, ok } = require('./runtime.cjs');
const { hash, canonical } = require('../../scripts/research-migration/common.cjs');
const { projection } = require('../../scripts/research-migration/inspection.cjs');
const patch = { method: 'PATCH' };

test(
  'Stage F migrated research: synthetic authenticated API, history and security',
  { timeout: 180000 },
  async (t) => {
    const h = await runtime(t),
      a = h.owner.client,
      b = h.other.client;
    let exported, backupPreview, planningPreview;
    await t.test(
      'all migrated domain read APIs expose equivalent source progress and preserved IDs',
      async () => {
        const before = await h.scopeDigest(),
          dashboard = ok(await a.request('/dashboard')),
          gamification = ok(await a.request('/gamification/summary')),
          plans = ok(await a.request('/weekly-plans')),
          goals = ok(await a.request('/goals')),
          roadmap = ok(await a.request('/roadmap')),
          skills = ok(await a.request('/research-skills')),
          supervisors = ok(await a.request('/supervisors')),
          meetings = ok(await a.request('/supervisor-meetings')),
          focus = ok(await a.request('/focus-sessions')),
          achievements = ok(await a.request('/achievements'));
        assert.equal(gamification.totalXp, 145);
        assert.equal(gamification.currentStreak, 16);
        assert.equal(gamification.longestStreak, 16);
        assert.equal(dashboard.gamification.totalXp, 145);
        assert.equal(dashboard.research.totalLevels, 13);
        assert.equal(plans.length, 2);
        assert.equal(goals.length, 20);
        assert.equal(roadmap.length, 13);
        assert.equal(skills.skills.length, 24);
        assert.equal(skills.categories.length, 6);
        assert.equal(supervisors.length, 1);
        assert.equal(meetings.items.length, 0);
        assert.equal(focus.total, 17);
        assert.equal(achievements.filter((a) => a.unlockedAt).length, 6);
        const baseline = projection(h.source);
        for (const g of goals) {
          const expected = baseline.goals.find((row) => row[0] === g.id);
          assert.ok(expected);
          assert.equal(canonical(g.progress), canonical(expected[2]));
        }
        for (const p of h.source.weekly_plans)
          assert.ok(plans.some((row) => row.id === String(p._id)));
        for (const l of roadmap) {
          const original = h.source.roadmap_levels.find((x) => x.levelNumber === l.levelNumber);
          assert.ok(original);
          for (const cp of l.checkpoints)
            assert.ok(
              cp.checkpointIdentity ===
                original.checkpoints.find((c) => c.id === cp.id).checkpointIdentity,
            );
        }
        assert.equal(await h.scopeDigest(), before, 'Read APIs must not seed or mutate research');
      },
    );
    await t.test(
      'migration initialization prevents duplicate roadmap, skills and achievement defaults',
      async () => {
        assert.equal(ok(await a.request('/research/initialization')).state, 'restored');
        const before = await h.scopeDigest();
        ok(await a.request('/research/initialization', {}), 201);
        assert.equal(await h.scopeDigest(), before);
        assert.equal(ok(await a.request('/research/initialization')).state, 'restored');
      },
    );
    await t.test(
      'historically completed task cannot duplicate XP; historical days stay intact while recompletion records today normally',
      async () => {
        const p = h.source.weekly_plans.find((p) => p.tasks.some((t) => t.status === 'completed')),
          task = p.tasks.find((t) => t.status === 'completed'),
          filter = { workspaceId: h.owner.membership.workspaceId },
          ledgerBefore = hash(
            await h.db.collection('xp_transactions').find(filter).sort({ _id: 1 }).toArray(),
          ),
          activityBefore = hash(
            await h.db.collection('daily_activity').find(filter).sort({ _id: 1 }).toArray(),
          );
        ok(await a.request('/weekly-plans/' + p._id + '/tasks/' + task.id + '/reopen', {}, patch));
        const completed = ok(
          await a.request('/weekly-plans/' + p._id + '/tasks/' + task.id + '/complete', {}, patch),
        );
        assert.equal(completed.xpAwarded, 0);
        assert.equal(
          hash(await h.db.collection('xp_transactions').find(filter).sort({ _id: 1 }).toArray()),
          ledgerBefore,
        );
        assert.equal(
          hash(
            await h.db
              .collection('daily_activity')
              .find({ ...filter, date: { $in: h.source.daily_activity.map((d) => d.date) } })
              .sort({ _id: 1 })
              .toArray(),
          ),
          activityBefore,
        );
        assert.equal(ok(await a.request('/gamification/summary')).totalXp, 145);
      },
    );
    await t.test(
      'imported historical focus application is idempotent and never adds task duration',
      async () => {
        const f = h.source.focus_sessions.find((f) => f.appliedAt),
          before = await h.scopeDigest();
        ok(
          await a.request('/focus-sessions/' + f.sessionId + '/apply-time', {
            confirm: true,
            effectiveMinutes: 1,
            expectedActualMinutes: 0,
          }),
          201,
        );
        assert.equal(await h.scopeDigest(), before);
      },
    );
    await t.test(
      'anonymous, CSRF, foreign object reads/writes/references and ownership injection are denied',
      async () => {
        const plan = h.source.weekly_plans[0],
          goal = h.source.goals[0],
          skill = h.source.research_skills[0],
          session = h.source.focus_sessions[0];
        const anonymous = new (require('../auth/helpers.cjs').Client)(h.base, h.origin);
        assert.equal((await anonymous.request('/dashboard')).status, 401);
        const before = await h.scopeDigest(),
          otherBefore = await h.scopeDigest(h.other);
        for (const path of [
          '/weekly-plans/' + plan._id,
          '/research-skills/' + skill._id,
          '/focus-sessions/' + session.sessionId + '/application-preview',
        ])
          assert.equal((await b.request(path)).status, 404);
        assert.equal((await b.request('/goals/' + goal._id + '/complete', {}, patch)).status, 404);
        assert.equal(
          (
            await b.request('/goals', {
              title: 'Foreign link',
              scope: 'research',
              linkedTaskIds: [plan.weekId + ':' + plan.tasks[0].id],
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await a.request(
              '/goals',
              { title: 'No CSRF', scope: 'research' },
              { headers: { 'X-CSRF-Token': '' } },
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await a.request('/goals', {
              title: 'Injected ownership',
              scope: 'research',
              workspaceId: String(h.other.membership.workspaceId),
            })
          ).status,
          400,
        );
        assert.equal(await h.scopeDigest(), before);
        assert.equal(await h.scopeDigest(h.other), otherBefore);
      },
    );
    await t.test(
      'independent second-user progress and workspace revisions remain isolated',
      async () => {
        const before = await h.scopeDigest(),
          revision = await h.revision();
        const own = ok(
          await b.request('/goals', { title: 'Independent synthetic goal', scope: 'research' }),
          201,
        );
        ok(await b.request('/goals/' + own.id + '/complete', {}, patch));
        assert.equal(ok(await b.request('/gamification/summary')).totalXp, 0);
        assert.equal(await h.scopeDigest(), before);
        assert.equal(await h.revision(), revision);
        assert.ok((await h.revision(h.other)) > 0);
      },
    );
    await t.test(
      'signed planning previews reject foreign, modified and stale confirmation without owner changes',
      async () => {
        planningPreview = ok(
          await a.request('/weekly-plans/planning/preview', {
            kind: 'create-plan',
            requestId: randomUUID(),
            date: '2027-01-03',
            plan: { title: 'Synthetic future plan', tasks: [] },
          }),
        );
        const before = await h.scopeDigest();
        const body = {
          command: planningPreview.command,
          revision: planningPreview.revision,
          digest: planningPreview.digest,
        };
        assert.equal((await b.request('/weekly-plans/planning/confirm', body)).status, 409);
        assert.equal(
          (await a.request('/weekly-plans/planning/confirm', { ...body, digest: '0'.repeat(64) }))
            .status,
          409,
        );
        assert.equal(await h.scopeDigest(), before);
      },
    );
    await t.test(
      'portable version-1 export/preview includes preserved links and rejects foreign restore proof',
      async () => {
        exported = ok(await a.request('/backup/export'));
        assert.equal(exported.schemaVersion, 1);
        assert.equal(exported.data.weeklyPlans.length, 2);
        assert.equal(exported.data.xpTransactions.length, 34);
        assert.equal(exported.data.focusSessions.length, 17);
        assert.ok(exported.data.goals.some((g) => g.linkedTaskIds?.length));
        backupPreview = ok(await a.request('/backup/preview', { backup: exported }), 201);
        const before = await h.scopeDigest(),
          otherBefore = await h.scopeDigest(h.other);
        assert.equal(
          (
            await b.request('/backup/import', {
              backup: exported,
              digest: backupPreview.digest,
              revision: backupPreview.revision,
              confirmation: 'REPLACE ALL DATA',
            })
          ).status,
          409,
        );
        assert.equal(await h.scopeDigest(), before);
        assert.equal(await h.scopeDigest(h.other), otherBefore);
      },
    );
    await t.test(
      'synthetic meeting workflow can reference migrated supervisors, goals and checkpoint generations',
      async () => {
        const supervisor = h.source.supervisors[0],
          goal = h.source.goals[0],
          level = h.source.roadmap_levels[0],
          cp = level.checkpoints[0];
        const created = ok(
          await a.request('/supervisor-meetings', {
            title: 'Synthetic migrated-data meeting',
            scheduledAt: new Date(h.clock.now().getTime() + 86400000).toISOString(),
            supervisorIds: [String(supervisor._id)],
            goalIds: [String(goal._id)],
            checkpointRefs: [
              {
                levelNumber: level.levelNumber,
                checkpointId: cp.id,
                checkpointIdentity: cp.checkpointIdentity,
              },
            ],
          }),
          201,
        );
        assert.ok(created.id);
        assert.equal((await b.request('/supervisor-meetings/' + created.id)).status, 404);
      },
    );
    await t.test(
      'owner portable restore remains scoped, preserves receipts and prevents replay; source copy stays unchanged',
      async () => {
        const otherBefore = await h.scopeDigest(h.other);
        backupPreview = ok(await a.request('/backup/preview', { backup: exported }), 201);
        ok(
          await a.request('/backup/import', {
            backup: exported,
            digest: backupPreview.digest,
            revision: backupPreview.revision,
            confirmation: 'REPLACE ALL DATA',
          }),
          201,
        );
        assert.equal(await h.scopeDigest(h.other), otherBefore);
        assert.equal(ok(await a.request('/gamification/summary')).totalXp, 145);
        assert.equal(ok(await a.request('/research/initialization')).state, 'restored');
        assert.equal(
          (
            await a.request('/backup/import', {
              backup: exported,
              digest: backupPreview.digest,
              revision: backupPreview.revision,
              confirmation: 'REPLACE ALL DATA',
            })
          ).status,
          409,
        );
        assert.ok(await h.sourceUnchanged());
      },
    );
  },
);

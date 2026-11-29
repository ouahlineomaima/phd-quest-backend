const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const {
  CORE_COLLECTIONS,
  ACTIVITY_COLLECTIONS,
} = require('../../dist-auth/database/research-scope');
const { ACTIVITY_INDEXES } = require('../../dist-auth/database/research-persistence.module');
const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};
const patch = { method: 'PATCH' };
const version = (row) => ({ headers: { 'If-Match': JSON.stringify(row.editVersion) } });
async function scopedSnapshot(h, actor) {
  const workspaceId = new Types.ObjectId(actor.context.workspaceId);
  return JSON.stringify(
    await Promise.all(
      [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].map((name) =>
        h.connection.collection(name).find({ workspaceId }).sort({ _id: 1 }).toArray(),
      ),
    ),
  );
}
async function authContent(h) {
  const names = [
    'auth_users',
    'auth_identities',
    'auth_sessions',
    'auth_tokens',
    'workspaces',
    'workspace_memberships',
  ];
  return JSON.stringify(
    await Promise.all(
      names.map(async (name) =>
        (await h.connection.collection(name).find().sort({ _id: 1 }).toArray()).map((row) => {
          const result = { ...row };
          for (const field of ['authFence', 'mutationFence', 'authorizationFence', 'updatedAt'])
            delete result[field];
          return result;
        }),
      ),
    ),
  );
}
test(
  'portable v1 complete research graphs and private dashboard projections',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('portable-a@example.test'),
      b = await h.actor('portable-b@example.test');
    async function plan(actor, date) {
      const p = ok(
        await actor.client.request('/weekly-plans/planning/preview', {
          kind: 'create-plan',
          requestId: randomUUID(),
          date,
          plan: {
            title: 'Synthetic ' + date,
            tasks: [
              { id: 'read', title: 'Research practice', date, estimatedMinutes: 30, xpReward: 10 },
            ],
          },
        }),
      );
      return ok(
        await actor.client.request('/weekly-plans/planning/confirm', {
          command: p.command,
          digest: p.digest,
          revision: p.revision,
        }),
        201,
      ).plans[0];
    }
    const pa = await plan(a, '2026-11-29'),
      pa2 = await plan(a, '2026-12-06'),
      pb = await plan(b, '2026-11-29');
    ok(await b.client.request('/weekly-plans/' + pb.id + '/tasks/read/complete', {}, patch));
    const bDashboard = ok(await b.client.request('/dashboard')),
      bSnapshot = await scopedSnapshot(h, b);
    let goal, manual, category, skill, legacy, supervisor, meeting, file, first, cp;
    await t.test(
      'actual Mongo indexes and full core completion chains preserve independent private projections',
      async () => {
        for (const expected of ACTIVITY_INDEXES) {
          const found = (await h.connection.collection(expected.collection).indexes()).find(
            (i) => i.name === expected.options.name,
          );
          assert.ok(found);
          assert.deepEqual(found.key, expected.key);
          assert.equal(!!found.unique, !!expected.options.unique);
        }
        const roadmap = structuredClone(require('../../docs/contracts/roadmap.v1.example.json'));
        const preview = ok(await a.client.request('/roadmap/import/preview', { roadmap }));
        assert.equal(
          (
            await b.client.request('/roadmap/import/confirm', {
              roadmap: preview.roadmap,
              digest: preview.digest,
              revision: preview.revision,
              confirmation: 'REPLACE ROADMAP',
            })
          ).status,
          409,
        );
        ok(
          await a.client.request('/roadmap/import/confirm', {
            roadmap: preview.roadmap,
            digest: preview.digest,
            revision: preview.revision,
            confirmation: 'REPLACE ROADMAP',
          }),
          201,
        );
        goal = ok(
          await a.client.request('/goals', {
            title: 'Connected research',
            scope: 'research',
            linkedTaskIds: ['2026-11-29:read', '2026-12-06:read'],
          }),
          201,
        );
        manual = ok(
          await a.client.request('/goals', { title: 'Manual outcome', scope: 'research' }),
          201,
        );
        ok(await a.client.request('/goals/' + manual.id + '/complete', {}, patch));
        for (const p of [pa, pa2])
          ok(await a.client.request('/weekly-plans/' + p.id + '/tasks/read/complete', {}, patch));
        const current = ok(await a.client.request('/goals')).find((row) => row.id === goal.id);
        assert.equal(current.progress.percentage, 100);
        assert.equal(current.status, 'active');
        ok(await a.client.request('/goals/' + goal.id + '/complete', {}, patch));
        cp = ok(await a.client.request('/roadmap/0')).checkpoints[0];
        const linked = ok(
          await a.client.request(
            '/roadmap/0/checkpoints/' + cp.id + '/goals',
            { goalIds: [goal.id, manual.id] },
            patch,
          ),
        );
        assert.equal(linked.checkpoints[0].progress.percentage, 100);
        assert.equal(linked.checkpoints[0].completed, false);
        category = ok(
          await a.client.request('/research-skills/categories', { name: 'Portable methods' }),
          201,
        );
        skill = ok(
          await a.client.request('/research-skills', {
            name: 'Verified practice',
            categoryId: category.id,
            associations: [
              { sourceType: 'research_goal', sourceId: goal.id, targetLevel: 2 },
              { sourceType: 'weekly_task', sourceId: '2026-11-29:read', targetLevel: 2 },
              { sourceType: 'roadmap_checkpoint', sourceId: '0:' + cp.id, targetLevel: 2 },
            ],
          }),
          201,
        );
        legacy = ok(
          await a.client.request('/research-skills', {
            name: 'Historical checkpoint',
            categoryId: category.id,
            prerequisiteIds: [skill.id],
          }),
          201,
        );
        skill = ok(
          await a.client.request(
            '/research-skills/' + skill.id + '/proficiency',
            { level: 3, confirm: true },
            { ...patch, ...version(skill) },
          ),
        );
        skill = ok(
          await a.client.request(
            '/research-skills/' + skill.id + '/proficiency',
            { level: 1, confirm: true, justification: 'Historical decrease' },
            { ...patch, ...version(skill) },
          ),
        );
        skill = ok(
          await a.client.request(
            '/research-skills/' + skill.id + '/evidence',
            {
              title: 'Evidence',
              type: 'external_link',
              url: 'https://example.test/paper',
              description: 'Keep literal goal ID ' + goal.id,
            },
            version(skill),
          ),
          201,
        );
        supervisor = ok(
          await a.client.request('/supervisors', { name: 'Synthetic supervisor' }),
          201,
        );
        meeting = ok(
          await a.client.request('/supervisor-meetings', {
            title: 'Portable meeting',
            scheduledAt: '2026-12-15T10:00:00Z',
            type: 'online',
            supervisorIds: [supervisor.id],
            goalIds: [goal.id],
            checkpointRefs: [{ levelNumber: 0, checkpointId: cp.id }],
            notes: { decisions: 'Preserve this outcome' },
          }),
          201,
        );
        meeting = ok(
          await a.client.request(
            '/supervisor-meetings/' + meeting.id + '/actions',
            {
              title: 'Cross-week follow-up',
              phase: 'post_meeting',
              linkedTaskIds: ['2026-11-29:read', '2026-12-06:read'],
            },
            version(meeting),
          ),
          201,
        );
        ok(
          await a.client.request(
            '/roadmap/0/checkpoints/' + cp.id,
            { completed: true, evidence: 'Manually verified' },
            patch,
          ),
        );
        ok(await a.client.request('/roadmap/0/complete', { confirm: true }), 201);
        assert.deepEqual(ok(await b.client.request('/dashboard')), bDashboard);
        assert.equal(await scopedSnapshot(h, b), bSnapshot);
        const dashboard = ok(await a.client.request('/dashboard'));
        assert.equal(dashboard.gamification.totalXp, 20);
        assert.equal(dashboard.skills.totalActive, 2);
        assert.equal(dashboard.meetings.counts.upcoming, 1);
      },
    );
    await t.test(
      'restore remaps root and checkpoint identities consistently, preserves auth content and B records/indexes',
      async () => {
        file = ok(await a.client.request('/backup/export'));
        // Synthetic old-v1 history: identity-less checkpoint links remain unverified.
        file.data.researchSkills.find((row) => row.id === legacy.id).associations = [
          { sourceType: 'roadmap_checkpoint', sourceId: '1:chapter-1-review', targetLevel: 2 },
        ];
        const bp = await scopedSnapshot(h, b),
          security = await authContent(h),
          indexes = JSON.stringify(
            await Promise.all(
              [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].map((n) =>
                h.connection.collection(n).indexes(),
              ),
            ),
          );
        const preview = ok(await a.client.request('/backup/preview', { backup: file }), 201);
        const altered = structuredClone(file);
        altered.data.goals[0].title = 'Changed after review';
        assert.equal(
          (
            await a.client.request('/backup/import', {
              backup: altered,
              ...preview,
              confirmation: 'REPLACE ALL DATA',
            })
          ).status,
          400,
        ); // Preview metadata is not a valid request DTO.
        assert.equal(
          (
            await a.client.request('/backup/import', {
              backup: altered,
              digest: preview.digest,
              revision: preview.revision,
              confirmation: 'REPLACE ALL DATA',
            })
          ).status,
          409,
        );
        const restored = ok(
          await a.client.request('/backup/import', {
            backup: file,
            digest: preview.digest,
            revision: preview.revision,
            confirmation: 'REPLACE ALL DATA',
          }),
          201,
        );
        assert.equal(restored.digest, preview.digest);
        first = ok(await a.client.request('/backup/export'));
        const g = first.data.goals.find((row) => row.title === goal.title),
          s = first.data.researchSkills.find((row) => row.name === 'Verified practice'),
          m = first.data.supervisorMeetings[0],
          checkpoint = first.data.roadmapLevels[0].checkpoints[0];
        assert.notEqual(g.id, goal.id);
        assert.deepEqual(g.linkedTaskIds, goal.linkedTaskIds);
        assert.equal(g.status, 'completed');
        assert.equal(s.categoryId, first.data.skillCategories[0].id);
        assert.equal(s.associations.find((x) => x.sourceType === 'research_goal').sourceId, g.id);
        assert.equal(
          s.associations.find((x) => x.sourceType === 'roadmap_checkpoint').checkpointIdentity,
          checkpoint.checkpointIdentity,
        );
        assert.notEqual(
          checkpoint.checkpointIdentity,
          file.data.roadmapLevels[0].checkpoints[0].checkpointIdentity,
        );
        assert.equal(m.goalIds[0], g.id);
        assert.equal(m.supervisorIds[0], first.data.supervisors[0].id);
        assert.equal(m.checkpointRefs[0].checkpointIdentity, checkpoint.checkpointIdentity);
        assert.deepEqual(m.actions, file.data.supervisorMeetings[0].actions);
        assert.deepEqual(
          s.evidence,
          file.data.researchSkills.find((row) => row.id === skill.id).evidence,
        );
        assert.deepEqual(
          s.proficiencyHistory,
          file.data.researchSkills.find((row) => row.id === skill.id).proficiencyHistory,
        );
        for (const receipt of first.data.xpTransactions)
          assert.equal(
            receipt.metadata.planId,
            first.data.weeklyPlans.find((p) => p.weekId === receipt.metadata.weekId).id,
          );
        const old = first.data.researchSkills.find((row) => row.name === 'Historical checkpoint');
        assert.equal(old.associations[0].checkpointIdentity, undefined);
        assert.equal(old.prerequisiteIds[0], s.id);
        assert.equal(
          ok(await a.client.request('/research-skills/' + old.id)).associations[0].resolution,
          'unverified',
        );
        assert.ok(
          (await authContent(h)) === security,
          'Restore changed authentication security content',
        );
        assert.equal(await scopedSnapshot(h, b), bp);
        assert.equal(
          JSON.stringify(
            await Promise.all(
              [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].map((n) =>
                h.connection.collection(n).indexes(),
              ),
            ),
          ),
          indexes,
        );
      },
    );
    await t.test(
      'identical source backup restores independently and recompletion cannot duplicate historical XP',
      async () => {
        const aBefore = await scopedSnapshot(h, a),
          preview = ok(await b.client.request('/backup/preview', { backup: file }), 201);
        ok(
          await b.client.request('/backup/import', {
            backup: file,
            digest: preview.digest,
            revision: preview.revision,
            confirmation: 'REPLACE ALL DATA',
          }),
          201,
        );
        const second = ok(await b.client.request('/backup/export'));
        assert.equal(await scopedSnapshot(h, a), aBefore);
        for (const section of Object.keys(file.data)) {
          assert.equal(second.data[section].length, first.data[section].length);
          for (const row of second.data[section])
            assert.equal(
              first.data[section].some((r) => r.id === row.id),
              false,
            );
        }
        const p = second.data.weeklyPlans.find((row) => row.weekId === '2026-11-29');
        ok(await b.client.request('/weekly-plans/' + p.id + '/tasks/read/reopen', {}, patch));
        assert.equal(
          ok(await b.client.request('/weekly-plans/' + p.id + '/tasks/read/complete', {}, patch))
            .xpAwarded,
          0,
        );
        assert.equal(ok(await b.client.request('/gamification/summary')).totalXp, 20);
      },
    );
  },
);

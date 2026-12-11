const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('./helpers.cjs');
const {
  CORE_COLLECTIONS,
  ACTIVITY_COLLECTIONS,
} = require('../../dist-auth/database/research-scope');
const ok = (response, status = 200) => {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
};
const path = '/research/initialization';
const patch = { method: 'PATCH' };
const names = [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS];
async function snapshot(h, actor, control = true) {
  return JSON.stringify(
    await Promise.all(
      names
        .filter((n) => control || n !== '_application_control')
        .map((n) =>
          h.connection
            .collection(n)
            .find({ workspaceId: new Types.ObjectId(actor.context.workspaceId) })
            .sort({ _id: 1 })
            .toArray(),
        ),
    ),
  );
}
test(
  'actual authenticated runtime: explicit independent research initialization',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('journey-a@example.test'),
      b = await h.actor('journey-b@example.test');
    let populated;
    await t.test(
      'verification, login, startup, status and research GETs never initialize a journey',
      async () => {
        const before = await snapshot(h, a);
        for (const endpoint of [
          path,
          '/roadmap',
          '/goals',
          '/weekly-plans',
          '/research-skills',
          '/dashboard',
          '/achievements',
          '/focus-sessions/current',
        ])
          ok(await a.client.request(endpoint));
        assert.deepEqual(ok(await a.client.request(path)), {
          state: 'not_requested',
          templateVersion: null,
          initializedAt: null,
          canInitialize: true,
        });
        assert.equal(await snapshot(h, a), before);
        for (const n of names) assert.equal(await h.connection.collection(n).countDocuments(), 0);
      },
    );
    await t.test(
      'concurrent explicit initialization creates precisely the unchanged clean templates in A, leaving B empty',
      async () => {
        const beforeB = await snapshot(h, b);
        const requests = await Promise.all([
          a.client.request(path, {}),
          a.client.request(path, {}),
          a.client.request(path, {}),
        ]);
        for (const r of requests) assert.equal(ok(r, 201).state, 'initialized');
        const roadmap = ok(await a.client.request('/roadmap')),
          skills = ok(await a.client.request('/research-skills'));
        const {
          initialRoadmap,
        } = require('../../dist-auth/modules/roadmap/business/services/roadmap-seed');
        const {
          SKILL_TEMPLATE,
        } = require('../../dist-auth/modules/research-skills/business/services/skill-template');
        assert.deepEqual(
          roadmap.map((r) => r.title),
          initialRoadmap().map((r) => r.title),
        );
        assert.equal(roadmap.length, 13);
        assert.equal(roadmap[0].year, null);
        assert.equal(roadmap[0].status, 'current');
        assert.ok(roadmap.slice(1).every((r) => r.status === 'locked'));
        assert.ok(
          roadmap.every((r) =>
            r.checkpoints.every(
              (c) => !c.completed && !c.validatedAt && !c.firstValidatedAt && c.checkpointIdentity,
            ),
          ),
        );
        assert.equal(skills.categories.length, 6);
        assert.equal(skills.skills.length, 24);
        assert.deepEqual(
          skills.categories.map((c) => c.name),
          SKILL_TEMPLATE.map(([name]) => name),
        );
        assert.ok(
          skills.skills.every(
            (s) =>
              s.proficiency === 0 && s.evidence.length === 0 && s.proficiencyHistory.length === 0,
          ),
        );
        const achievements = ok(await a.client.request('/achievements'));
        assert.equal(achievements.length, 8);
        assert.ok(achievements.every((r) => r.unlockedAt === null));
        const summary = ok(await a.client.request('/gamification/summary'));
        assert.equal(summary.totalXp, 0);
        assert.equal(summary.currentStreak, 0);
        for (const endpoint of [
          '/weekly-plans',
          '/goals',
          '/supervisors',
          '/supervisor-meetings',
        ]) {
          const result = ok(await a.client.request(endpoint));
          assert.equal(Array.isArray(result) ? result.length : result.items.length, 0);
        }
        assert.equal(ok(await a.client.request('/focus-sessions/current')), null);
        assert.equal(await snapshot(h, b), beforeB);
      },
    );
    await t.test(
      'repeated initialization preserves customized records, proficiency and manually confirmed history',
      async () => {
        const structure = ok(await a.client.request('/roadmap/structure'));
        const preparation = structure.levels.find((level) => level.levelNumber === 0);
        ok(
          await a.client.request('/roadmap/commands', {
            revision: structure.revision,
            command: {
              type: 'edit-level',
              levelId: preparation.id,
              title: 'My independent preparation',
              description: preparation.description,
            },
          }),
          201,
        );
        let skill = ok(await a.client.request('/research-skills')).skills[0];
        skill = ok(
          await a.client.request(
            '/research-skills/' + skill.id + '/proficiency',
            { level: 2, confirm: true },
            { ...patch, headers: { 'If-Match': JSON.stringify(skill.editVersion) } },
          ),
        );
        assert.equal(skill.proficiency, 2);
        const goal = ok(
          await a.client.request('/goals', { title: 'A manual outcome', scope: 'research' }),
          201,
        );
        ok(await a.client.request('/goals/' + goal.id + '/complete', {}, patch));
        const current = ok(await a.client.request('/roadmap/structure'));
        ok(
          await a.client.request('/roadmap/commands', {
            revision: current.revision,
            command: {
              type: 'validate-checkpoint',
              levelId: preparation.id,
              checkpointIdentity: preparation.checkpoints.find(
                (checkpoint) => checkpoint.id === 'research-environment-ready',
              ).checkpointIdentity,
              completed: true,
              evidence: 'Explicit confirmation',
            },
          }),
          201,
        );
        const before = await snapshot(h, a, false);
        ok(await a.client.request(path, {}), 201);
        assert.equal(await snapshot(h, a, false), before);
        populated = ok(await a.client.request('/backup/export'));
      },
    );
    await t.test(
      'an injected failure after template writes rolls back all components, state and revision',
      async () => {
        const repo = h.get(
            'modules/achievements/persistence/repositories/achievements.repository',
            'AchievementsRepository',
          ),
          original = repo.initialize.bind(repo),
          before = await snapshot(h, b);
        repo.initialize = async (...args) => {
          await original(...args);
          throw new Error('private synthetic initialization failure');
        };
        try {
          const result = await b.client.request(path, {});
          assert.equal(result.status, 500);
          assert.doesNotMatch(
            JSON.stringify(result.body),
            /private synthetic|Mongo|stack|workspaceId/,
          );
        } finally {
          repo.initialize = original;
        }
        assert.equal(await snapshot(h, b), before);
        assert.equal(ok(await b.client.request(path)).state, 'not_requested');
      },
    );
    await t.test(
      'imports preserve their own roadmap; explicit initialization only fills missing components',
      async () => {
        const c = await h.actor('journey-import@example.test');
        const roadmap = structuredClone(require('../../docs/contracts/roadmap.v1.example.json'));
        roadmap.levels[0].title = 'Imported research environment';
        const preview = ok(await c.client.request('/roadmap/import/preview', { roadmap }));
        ok(
          await c.client.request('/roadmap/import/confirm', {
            roadmap: preview.roadmap,
            digest: preview.digest,
            revision: preview.revision,
            confirmation: 'REPLACE ROADMAP',
          }),
          201,
        );
        const before = JSON.stringify(ok(await c.client.request('/roadmap')));
        assert.equal(ok(await c.client.request(path)).state, 'not_requested');
        ok(await c.client.request(path, {}), 201);
        assert.equal(JSON.stringify(ok(await c.client.request('/roadmap'))), before);
        assert.equal(ok(await c.client.request('/research-skills')).skills.length, 24);
      },
    );
    await t.test(
      'empty and populated restores explicitly preserve destination initialization intent',
      async () => {
        const empty = ok(await b.client.request('/backup/export'));
        async function restore(actor, file) {
          const p = ok(await actor.client.request('/backup/preview', { backup: file }), 201);
          ok(
            await actor.client.request('/backup/import', {
              backup: file,
              digest: p.digest,
              revision: p.revision,
              confirmation: 'REPLACE ALL DATA',
            }),
            201,
          );
        }
        await restore(a, empty);
        assert.equal(ok(await a.client.request(path)).state, 'restored');
        const before = await snapshot(h, a, false);
        ok(await a.client.request(path, {}), 201);
        assert.equal(await snapshot(h, a, false), before);
        const restoredEmpty = ok(await a.client.request('/backup/export'));
        assert.ok(
          Object.entries(restoredEmpty.counts).every(([section, count]) =>
            section === 'roadmapState' ? count === 1 : count === 0,
          ),
        );
        assert.deepEqual(restoredEmpty.data.roadmapState[0].years, []);
        await restore(b, populated);
        assert.equal(ok(await b.client.request(path)).state, 'restored');
        const saved = await snapshot(h, b, false);
        ok(await b.client.request(path, {}), 201);
        assert.equal(await snapshot(h, b, false), saved);
        assert.equal(ok(await b.client.request('/roadmap'))[0].title, 'My independent preparation');
      },
    );
    await t.test(
      'anonymous, missing CSRF, owner spoofing and unsupported memberships cannot initialize',
      async () => {
        assert.equal((await h.client().request(path)).status, 401);
        assert.equal(
          (await a.client.request(path, { workspaceId: b.context.workspaceId })).status,
          400,
        );
        assert.equal(
          (await a.client.request(path, {}, { headers: { 'x-csrf-token': randomUUID() } })).status,
          403,
        );
        const member = h.get(
          'modules/workspaces/persistence/repositories/workspaces.repository',
          'WorkspacesRepository',
        );
        for (const role of ['ADMIN', 'MEMBER', 'VIEWER']) {
          await member.memberships.updateOne(
            { workspaceId: a.context.workspaceId, userId: a.context.userId },
            { $set: { role } },
          );
          assert.equal((await a.client.request(path, {})).status, 403);
        }
        await member.memberships.updateOne(
          { workspaceId: a.context.workspaceId, userId: a.context.userId },
          { $set: { role: 'OWNER' } },
        );
        assert.equal((await a.client.request('/goals/migration/preview')).status, 404);
        assert.equal((await a.client.request('/goals/migration/confirm', {})).status, 404);
      },
    );
  },
);

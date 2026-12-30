const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const legacy = require('../../docs/contracts/weekly-plan.v1.example.json');
const ok = (result) => {
  assert.ok([200, 201].includes(result.status), JSON.stringify(result.body));
  return result.body;
};
test(
  'v1/v2 guarded imports, resources, identity, rollback, isolation and backup restoration',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('import-v2-a@example.test'),
      b = await h.actor('import-v2-b@example.test');
    const call = async (path, body, actor = a) => ok(await actor.client.request(path, body));
    const preview = (command, actor = a) =>
      call(
        '/weekly-plans/planning/preview',
        { requestId: randomUUID(), kind: 'import', ...command },
        actor,
      );
    const payload = (p) => ({ command: p.command, revision: p.revision, digest: p.digest });
    const confirm = (p, actor = a) => call('/weekly-plans/planning/confirm', payload(p), actor);
    const categories = await call('/resource-categories/initialize', {});
    const category = categories.items[0].name;
    const file = () => {
      const p = structuredClone(legacy);
      delete p.objectives;
      return {
        ...p,
        schemaVersion: 2,
        goals: [
          { id: 'synthesis', title: 'Synthetic synthesis' },
          { id: 'notes', title: 'Synthetic notes' },
        ],
        tasks: p.tasks.map((task) => ({ ...task, goalRefs: ['synthesis', 'notes', 'unknown'] })),
        resourceImport: {
          resources: [
            {
              id: 'R1',
              title: 'Synthetic reference',
              url: 'https://example.test/import-v2',
              category,
            },
          ],
          links: {
            tasks: [{ taskId: p.tasks[0].id, resourceIds: ['R1'] }],
            goals: [{ goalId: 'synthesis', resourceIds: ['R1'] }],
          },
        },
      };
    };
    let first, originalGoals;
    await t.test(
      'v2 multiple task links and resource links persist atomically; warnings do not block',
      async () => {
        first = await preview({ importedPlan: file() });
        assert.equal(first.canConfirm, true, JSON.stringify(first.issues));
        assert.equal(first.goalImport.warnings.length, file().tasks.length);
        await confirm(first);
        originalGoals = await call('/goals');
        assert.equal(originalGoals.length, 2);
        assert.ok(originalGoals.every((goal) => goal.linkedTaskIds.length === file().tasks.length));
        const resources = await call('/resources');
        assert.equal(resources.items.length, 1);
        assert.deepEqual(resources.items[0].linkCounts, { tasks: 1, goals: 1, total: 2 });
        assert.equal(
          (await a.client.request('/weekly-plans/planning/confirm', payload(first))).status,
          409,
        );
      },
    );
    await t.test(
      'repeat import preserves IDs, links and goal properties; decisions and edits are proof-bound',
      async () => {
        const repeat = file();
        repeat.goals[0].title = 'Do not overwrite';
        repeat.tasks[0].goalRefs = [];
        const p = await preview({ importedPlan: repeat });
        assert.equal(p.canConfirm, true, JSON.stringify(p.issues));
        await confirm(p);
        const after = await call('/goals');
        assert.deepEqual(
          after.map((g) => [g.id, g.title, g.linkedTaskIds]),
          originalGoals.map((g) => [g.id, g.title, g.linkedTaskIds]),
        );
        const changed = payload(p);
        changed.command = structuredClone(p.command);
        changed.command.importedPlan.tasks[0].goalRefs = ['synthesis'];
        assert.equal(
          (await a.client.request('/weekly-plans/planning/confirm', changed)).status,
          409,
        );
        assert.equal(
          (await b.client.request('/weekly-plans/planning/confirm', payload(p))).status,
          409,
        );
      },
    );
    await t.test('duplicate title, reuse, skip, unresolved and cross-workspace reuse', async () => {
      const p = file();
      p.goals[0].id = 'reuse-synthesis';
      p.goals[1].id = 'skip-notes';
      p.tasks.forEach((task) => (task.goalRefs = ['reuse-synthesis', 'skip-notes', 'missing']));
      p.resourceImport.links.goals[0].goalId = 'reuse-synthesis';
      const conflict = await preview({ importedPlan: p });
      assert.equal(conflict.canConfirm, false);
      assert.ok(conflict.issues.some((i) => i.code === 'IMPORT_GOAL_DECISION'));
      const choices = [
        { sourceId: 'reuse-synthesis', action: 'reuse', goalId: originalGoals[0].id },
        { sourceId: 'skip-notes', action: 'skip' },
      ];
      const resolved = await preview({ importedPlan: p, importGoalResolutions: choices });
      assert.equal(resolved.canConfirm, true, JSON.stringify(resolved.issues));
      await confirm(resolved);
      assert.equal((await call('/goals')).length, 2);
      const foreign = await b.client.request('/weekly-plans/planning/preview', {
        requestId: randomUUID(),
        kind: 'import',
        importedPlan: p,
        importGoalResolutions: choices,
      });
      assert.equal(foreign.status, 400);
    });
    await t.test(
      'v1 conversion and objective resource aliases retain repeat identity',
      async () => {
        const p = structuredClone(legacy);
        p.weekId = p.startDate = '2026-11-22';
        p.endDate = '2026-11-28';
        p.tasks.forEach((task) => (task.date = '2026-11-23'));
        p.resourceImport = {
          resources: [
            {
              id: 'R1',
              title: 'Legacy reference',
              url: 'https://example.test/import-v1',
              category,
            },
          ],
          links: { goals: [{ goalId: 'objective:0', resourceIds: ['R1'] }] },
        };
        const result = await preview({ importedPlan: p });
        assert.equal(result.canConfirm, true, JSON.stringify(result.issues));
        await confirm(result);
        const count = (await call('/goals')).length;
        const repeat = await preview({ importedPlan: p });
        assert.equal(repeat.canConfirm, true, JSON.stringify(repeat.issues));
        await confirm(repeat);
        assert.equal((await call('/goals')).length, count);
        const resources = await call('/resources');
        assert.equal(
          resources.items.find((row) => row.title === 'Legacy reference').linkCounts.goals,
          1,
        );
      },
    );
    await t.test(
      'new import mappings export, strictly validate and restore with remapped owned IDs',
      async () => {
        const backup = await call('/backup/export');
        const row = backup.data.weeklyPlans.find((row) => row.weekId === file().weekId);
        assert.ok(row.importedGoalMappings.length >= 2);
        const p = await call('/backup/preview', { backup }, b);
        await call(
          '/backup/import',
          { backup, revision: p.revision, digest: p.digest, confirmation: 'REPLACE ALL DATA' },
          b,
        );
        const restored = await call('/backup/export', undefined, b);
        const remapped = restored.data.weeklyPlans.find((row) => row.weekId === file().weekId);
        assert.ok(
          remapped.importedGoalMappings.every((mapping) =>
            restored.data.goals.some((goal) => goal.id === mapping.goalId),
          ),
        );
        assert.notEqual(
          remapped.importedGoalMappings[0].goalId,
          row.importedGoalMappings[0].goalId,
        );
        const repeated = await preview({ importedPlan: file() }, b);
        assert.equal(repeated.canConfirm, true, JSON.stringify(repeated.issues));
        await confirm(repeated, b);
        assert.equal((await call('/goals', undefined, b)).length, backup.data.goals.length);
      },
    );
  },
);
test(
  'stale proof, atomic rollback and completed-task history preservation',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('import-v2-history@example.test');
    const call = async (path, body, options) => ok(await a.client.request(path, body, options));
    const file = structuredClone(legacy);
    delete file.objectives;
    file.schemaVersion = 2;
    file.goals = [{ id: 'history', title: 'History preserved' }];
    file.tasks.forEach((task) => (task.goalRefs = ['history']));
    const preview = () =>
      call('/weekly-plans/planning/preview', {
        requestId: randomUUID(),
        kind: 'import',
        importedPlan: file,
      });
    const payload = (p) => ({ command: p.command, revision: p.revision, digest: p.digest });
    const result = await call('/weekly-plans/planning/confirm', payload(await preview()));
    const id = result.plans[0].id;
    await call(
      '/weekly-plans/' + id + '/tasks/' + file.tasks[0].id + '/complete',
      { actualMinutes: 17 },
      { method: 'PATCH' },
    );
    const before = await call('/weekly-plans/' + id);
    const goalsBefore = await call('/goals');
    await call('/weekly-plans/planning/confirm', payload(await preview()));
    const after = await call('/weekly-plans/' + id);
    assert.deepEqual(after.tasks, before.tasks);
    assert.deepEqual(
      (await call('/goals')).map((goal) => goal.linkedTaskIds),
      goalsBefore.map((goal) => goal.linkedTaskIds),
    );
    const stale = await preview();
    await call('/resource-categories/initialize', {});
    assert.equal(
      (await a.client.request('/weekly-plans/planning/confirm', payload(stale))).status,
      409,
    );
    file.tasks[0].title = 'Must roll back';
    const fresh = await preview();
    const service = h.get(
      'modules/weekly-plans/business/services/planning-goals.service',
      'PlanningGoalsService',
    );
    const persist = service.persist;
    service.persist = async () => {
      throw Error('Synthetic rollback');
    };
    try {
      assert.equal(
        (await a.client.request('/weekly-plans/planning/confirm', payload(fresh))).status,
        500,
      );
    } finally {
      service.persist = persist;
    }
    assert.deepEqual((await call('/weekly-plans/' + id)).tasks, after.tasks);
  },
);

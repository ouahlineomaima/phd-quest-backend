const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('./helpers.cjs');
const {
  validateRoadmapImport,
} = require('../../dist-auth/modules/roadmap/business/services/roadmap-import-validation');
const {
  defaultIslandStyle,
} = require('../../dist-auth/modules/roadmap/business/services/island-style');

test(
  'dedicated roadmap management: transactional ordering, styles and bidirectional links',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('management-a@example.test'),
      b = await h.actor('management-b@example.test');
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const initialize = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
    const planning = h.get(
      'modules/weekly-plans/business/services/weekly-planning.service',
      'WeeklyPlanningService',
    );
    const goals = h.get('modules/goals/business/services/goals.service', 'GoalsService');
    const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    const importer = h.get(
      'modules/roadmap/business/services/roadmap-import.service',
      'RoadmapImportService',
    );
    const view = (context = a.context) => manager.structure(context);
    const command = async (command, context = a.context) =>
      manager.execute({ revision: (await view(context)).revision, command }, context);
    const plan = async (command) => {
      const preview = await planning.preview({ requestId: randomUUID(), ...command }, a.context);
      assert.equal(preview.canConfirm, true, JSON.stringify(preview.issues));
      return planning.confirm(
        { command: preview.command, revision: preview.revision, digest: preview.digest },
        a.context,
      );
    };
    await initialize.initialize(a.context);
    await initialize.chooseEmpty(b.context);
    let original = await view(),
      future = original.levels[8],
      movedId = future.id;
    await t.test(
      'styles default deterministically; year create/edit and future ordering/movement preserve identities',
      async () => {
        assert.ok(original.years.every((y) => y.islandStyle === defaultIslandStyle(y.id)));
        await command({ type: 'add-year', title: 'Extension', islandStyle: 'fortress' });
        let state = await view(),
          extension = state.years.at(-1);
        await command({
          type: 'rename-year',
          yearId: extension.id,
          title: 'Extension edited',
          islandStyle: 'temple',
        });
        await command({ type: 'move-level', levelId: future.id, yearId: extension.id });
        state = await view();
        let changed = state.levels.find((l) => l.id === future.id);
        assert.equal(changed.yearId, extension.id);
        assert.deepEqual(changed.checkpoints, future.checkpoints);
        assert.equal(changed.levelNumber, future.levelNumber);
        const year = state.years[1],
          members = state.levels.filter((l) => l.yearId === year.id);
        await command({
          type: 'reorder-levels',
          yearId: year.id,
          levelIds: members.map((l) => l.id).reverse(),
        });
        assert.deepEqual(
          (await view()).levels.filter((l) => l.yearId === year.id).map((l) => l.id),
          members.map((l) => l.id).reverse(),
        );
        const ids = (await view()).years.map((y) => y.id);
        [ids[1], ids[2]] = [ids[2], ids[1]];
        await command({ type: 'reorder-years', yearIds: ids });
        assert.deepEqual(
          (await view()).years.map((y) => y.id),
          ids,
        );
        assert.equal((await view()).years.at(-1).islandStyle, 'temple');
        await assert.rejects(
          command({ type: 'reorder-years', yearIds: ids.slice(1) }),
          /order changed/i,
        );
        await assert.rejects(
          command({ type: 'reorder-levels', yearId: randomUUID(), levelIds: [] }),
          /year no longer/i,
        );
        await assert.rejects(
          command({ type: 'move-level', levelId: future.id, yearId: extension.id }, b.context),
          /future levels|not found/i,
        );
        const stateBefore = await view();
        await assert.rejects(
          manager.execute(
            {
              revision: original.revision,
              command: { type: 'rename-year', yearId: extension.id, title: 'Stale' },
            },
            a.context,
          ),
          /changed/i,
        );
        assert.deepEqual((await view()).years, stateBefore.years);
      },
    );
    await t.test(
      'goal create/edit uses atomic checkpoint associations; both entry points preserve other goals',
      async () => {
        const target = (await view()).levels.find((l) => l.id === movedId),
          cp = target.checkpoints[0];
        const link = { levelId: target.id, checkpointIdentity: cp.checkpointIdentity };
        const created = await plan({
          kind: 'create-goal',
          goal: { title: 'Management linked goal', scope: 'research' },
          goalCheckpointLinks: [link],
        });
        assert.ok(created);
        let goal = (await goals.list({}, undefined, undefined, a.context)).find(
          (g) => g.title === 'Management linked goal',
        );
        assert.ok(
          (await view()).levels
            .find((l) => l.id === target.id)
            .checkpoints[0].goalIds.includes(goal.id),
        );
        const other = await goals.create(
          { title: 'Other linked goal', type: 'research' },
          undefined,
          a.context,
        );
        await command({
          type: 'link-goals',
          levelId: target.id,
          checkpointIdentity: cp.checkpointIdentity,
          goalIds: [goal.id, other.id],
        });
        goal = (await goals.list({}, undefined, undefined, a.context)).find(
          (g) => g.id === goal.id,
        );
        const edit = {
          kind: 'edit-goal',
          goalId: goal.id,
          goalVersion: goal.editVersion,
          goal: { title: 'Edited linked goal', scope: 'research' },
        };
        await plan(edit);
        assert.deepEqual(
          (await view()).levels.find((l) => l.id === target.id).checkpoints[0].goalIds,
          [goal.id, other.id],
        );
        goal = (await goals.list({}, undefined, undefined, a.context)).find(
          (g) => g.id === goal.id,
        );
        await plan({ ...edit, goalVersion: goal.editVersion, goalCheckpointLinks: [] });
        assert.deepEqual(
          (await view()).levels.find((l) => l.id === target.id).checkpoints[0].goalIds,
          [other.id],
        );
        const before = (await goals.list({}, undefined, undefined, a.context)).length;
        await assert.rejects(
          plan({
            kind: 'create-goal',
            goal: { title: 'Must roll back', scope: 'research' },
            goalCheckpointLinks: [{ ...link, checkpointIdentity: randomUUID() }],
          }),
          /existing checkpoints/i,
        );
        assert.equal((await goals.list({}, undefined, undefined, a.context)).length, before);
        const pending = await planning.preview(
          {
            requestId: randomUUID(),
            kind: 'create-goal',
            goal: { title: 'Stale link', scope: 'research' },
            goalCheckpointLinks: [link],
          },
          a.context,
        );
        await command({
          type: 'edit-level',
          levelId: target.id,
          title: target.title,
          description: target.description,
          objectives: target.objectives,
        });
        await assert.rejects(
          planning.confirm(
            { command: pending.command, revision: pending.revision, digest: pending.digest },
            a.context,
          ),
          /changed|stale/i,
        );
        const malformed = await a.client.request('/weekly-plans/planning/preview', {
          requestId: randomUUID(),
          kind: 'create-goal',
          goal: { title: 'Bad link', scope: 'research' },
          goalCheckpointLinks: [{ levelId: target.id, checkpointIdentity: 'invalid' }],
        });
        assert.equal(malformed.status, 400);
      },
    );
    await t.test(
      'historical/current topology remains protected, including Camp to Level 1',
      async () => {
        let state = await view(),
          camp = state.levels[0];
        for (const cp of camp.checkpoints.filter((c) => c.mandatory))
          await command({
            type: 'validate-checkpoint',
            levelId: camp.id,
            checkpointIdentity: cp.checkpointIdentity,
            completed: true,
            evidence: '',
          });
        await command({ type: 'complete-level', levelId: camp.id, confirm: true });
        state = await view();
        const current = state.levels.find((l) => l.status === 'current');
        assert.equal(current.displayNumber, 1);
        await assert.rejects(
          command({ type: 'move-level', levelId: current.id, yearId: state.years.at(-1).id }),
          /future levels/i,
        );
        const members = state.levels.filter((l) => l.yearId === current.yearId);
        await assert.rejects(
          command({
            type: 'reorder-levels',
            yearId: current.yearId,
            levelIds: members.map((l) => l.id).reverse(),
          }),
          /current|prefix|progression/i,
        );
        await assert.rejects(
          command({ type: 'reorder-years', yearIds: state.years.map((y) => y.id).reverse() }),
          /current|prefix|progression/i,
        );
        const date = state.levels[0].completedAt;
        await command({
          type: 'edit-level',
          levelId: camp.id,
          title: camp.title,
          description: camp.description,
          objectives: ['Edited outcome'],
        });
        assert.deepEqual((await view()).levels[0].completedAt, date);
        await command({
          type: 'add-checkpoint',
          levelId: camp.id,
          title: 'New required',
          mandatory: true,
        });
        assert.equal((await view()).levels[0].needsRevalidation, true);
        assert.equal((await view()).levels.find((l) => l.status === 'current').id, current.id);
      },
    );
    await t.test(
      'styles round-trip templates and backup remapping; legacy inputs remain valid',
      async () => {
        const state = await view();
        const template = {
          schemaVersion: 2,
          roadmapId: 'management-template',
          title: 'Synthetic template',
          years: state.years.map((y) => ({
            id: 'year-' + y.id,
            title: y.title,
            islandStyle: y.islandStyle,
          })),
          levels: state.levels.map((l) => ({
            phase: l.phase,
            yearId: l.yearId ? 'year-' + l.yearId : null,
            title: l.title,
            description: l.description,
            objectives: l.objectives,
            checkpoints: l.checkpoints.map((c, i) => ({
              id: 'checkpoint-' + i,
              title: c.title,
              description: c.description,
              required: c.mandatory,
            })),
          })),
        };
        validateRoadmapImport(template);
        const preview = await importer.preview(template, b.context);
        await importer.confirm(
          {
            roadmap: preview.roadmap,
            revision: preview.revision,
            digest: preview.digest,
            confirmation: 'REPLACE ROADMAP',
          },
          b.context,
        );
        assert.deepEqual(
          (await view(b.context)).years.map((y) => y.islandStyle),
          state.years.map((y) => y.islandStyle),
        );
        const legacy = structuredClone(template);
        legacy.years.forEach((y) => delete y.islandStyle);
        validateRoadmapImport(legacy);
        validateRoadmapImport(require('../../docs/contracts/roadmap.v1.example.json'));
        const file = await backup.export(a.context),
          p = await backup.preview(file, b.context);
        await backup.restore(
          {
            backup: file,
            revision: p.revision,
            digest: p.digest,
            confirmation: 'REPLACE ALL DATA',
          },
          b.context,
        );
        assert.deepEqual(
          (await view(b.context)).years.map((y) => y.islandStyle),
          state.years.map((y) => y.islandStyle),
        );
        const noStyles = structuredClone(file);
        noStyles.data.roadmapState.forEach((s) => s.years.forEach((y) => delete y.islandStyle));
        await backup.preview(noStyles, b.context);
      },
    );
  },
);

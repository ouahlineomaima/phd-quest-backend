const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('./helpers.cjs');
const {
  fingerprint,
} = require('../../dist-auth/modules/roadmap/business/services/flexible-roadmap');
test(
  'roadmap level editing and historical revalidation in owned synthetic workspaces',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('level-edit-a@example.test'),
      b = await h.actor('level-edit-b@example.test');
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const initialize = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
    const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    const goals = h.get('modules/goals/business/services/goals.service', 'GoalsService');
    const importer = h.get(
      'modules/roadmap/business/services/roadmap-import.service',
      'RoadmapImportService',
    );
    const view = (context = a.context) => manager.structure(context);
    const cmd = async (command, context = a.context) =>
      manager.execute({ revision: (await view(context)).revision, command }, context);
    const level = async (id) => (await view()).levels.find((row) => row.id === id);
    const definitions = (row) =>
      row.checkpoints.map((cp) => ({
        checkpointIdentity: cp.checkpointIdentity,
        title: cp.title,
        description: cp.description ?? '',
        mandatory: cp.mandatory,
      }));
    const edit = (row, checkpoints, deleteCheckpointIds = []) => ({
      type: 'edit-checkpoints',
      levelId: row.id,
      checkpoints,
      deleteCheckpointIds,
    });
    const remove = async (command) => {
      const input = { revision: (await view()).revision, command },
        preview = await manager.preview(input, a.context);
      return {
        preview,
        confirm: () =>
          manager.execute(input, a.context, {
            ...input,
            digest: preview.digest,
            confirmation: 'DELETE',
          }),
      };
    };
    const validate = (row, cp, completed) =>
      cmd({
        type: 'validate-checkpoint',
        levelId: row.id,
        checkpointIdentity: cp.checkpointIdentity,
        completed,
        evidence: cp.evidence ?? '',
      });
    await initialize.initialize(a.context);
    await initialize.initialize(b.context);
    const old = await backup.export(a.context),
      campId = (await view()).levels[0].id;
    let targetId, targetDate, laterCompletedId, currentId, goal, protectedData, legacy;
    await t.test(
      'old records remain unchanged; outcome CRUD/reordering is transactional and validated',
      async () => {
        assert.ok((await view()).levels.every((row) => row.needsRevalidation === undefined));
        legacy = structuredClone(old);
        legacy.schemaVersion = 1;
        delete legacy.data.roadmapState;
        delete legacy.counts.roadmapState;
        legacy.data.roadmapLevels = legacy.data.roadmapLevels.map(
          ({ phase, yearId, order, ...row }) => row,
        );
        await backup.preview(legacy, b.context);
        const camp = await level(campId),
          identity = fingerprint(camp.checkpoints);
        await cmd({
          type: 'edit-level',
          levelId: camp.id,
          title: camp.title,
          description: camp.description,
          objectives: ['Second outcome', 'First outcome'],
        });
        assert.deepEqual((await level(campId)).objectives, ['Second outcome', 'First outcome']);
        await cmd({
          type: 'edit-level',
          levelId: camp.id,
          title: camp.title,
          description: camp.description,
          objectives: ['Edited first'],
        });
        assert.equal(fingerprint((await level(campId)).checkpoints), identity);
        await assert.rejects(
          cmd({
            type: 'edit-level',
            levelId: camp.id,
            title: camp.title,
            description: camp.description,
            objectives: [''],
          }),
          /nonempty/i,
        );
        const changed = await level(campId);
        assert.deepEqual(changed.objectives, ['Edited first']);
      },
    );
    await t.test(
      'Preparation Camp completes explicitly and unlocks Level 1; later historical prefix is preserved',
      async () => {
        const camp = await level(campId);
        await validate(camp, camp.checkpoints[0], true);
        await cmd({ type: 'complete-level', levelId: camp.id, confirm: true });
        let current = (await view()).levels.find((row) => row.status === 'current');
        assert.equal(current.displayNumber, 1);
        targetId = current.id;
        for (let n = 0; n < 2; n++) {
          h.clock.advance(1000);
          current = (await view()).levels.find((row) => row.status === 'current');
          await validate(current, current.checkpoints[0], true);
          await cmd({ type: 'complete-level', levelId: current.id, confirm: true });
          if (n === 1) laterCompletedId = current.id;
        }
        targetDate = (await level(targetId)).completedAt.toISOString();
        currentId = (await view()).levels.find((row) => row.status === 'current').id;
        assert.equal((await view()).levels.find((row) => row.id === currentId).displayNumber, 3);
      },
    );
    await t.test(
      'task-backed goal links survive definition edits/reordering in a completed level',
      async () => {
        const planning = h.get(
          'modules/weekly-plans/business/services/weekly-planning.service',
          'WeeklyPlanningService',
        );
        const planCommand = async (command) => {
          const preview = await planning.preview(
            { requestId: randomUUID(), ...command },
            a.context,
          );
          assert.equal(preview.canConfirm, true);
          return planning.confirm(
            { command: preview.command, revision: preview.revision, digest: preview.digest },
            a.context,
          );
        };
        await planCommand({
          kind: 'create-plan',
          date: '2026-12-20',
          plan: { title: 'Isolated retained work', capacityMinutes: 360 },
        });
        const result = await planCommand({
          kind: 'create-task',
          date: '2026-12-20',
          task: { title: 'Retained synthetic task', estimatedMinutes: 30, xpReward: 7 },
        });
        const plan = result.plans[0];
        await h
          .get(
            'modules/weekly-plans/business/services/task-progress.service',
            'TaskProgressService',
          )
          .change(plan.id, plan.tasks[0].id, 'complete', 30, a.context);
        goal = await goals.create(
          {
            title: 'Retained task-backed goal',
            type: 'research',
            linkedTaskIds: [plan.weekId + ':' + plan.tasks[0].id],
          },
          undefined,
          a.context,
        );
        let row = await level(targetId),
          first = row.checkpoints[0];
        await cmd({
          type: 'link-goals',
          levelId: row.id,
          checkpointIdentity: first.checkpointIdentity,
          goalIds: [goal.id],
        });
        row = await level(targetId);
        first = row.checkpoints[0];
        h.clock.advance(1000);
        await cmd(
          edit(row, [
            { title: 'Optional new checkpoint', description: 'Optional', mandatory: false },
            { ...definitions(row)[0], title: 'Edited historical definition' },
          ]),
        );
        const saved = await level(targetId),
          kept = saved.checkpoints[1];
        assert.equal(kept.id, first.id);
        assert.equal(kept.checkpointIdentity, first.checkpointIdentity);
        assert.deepEqual(kept.goalIds, [goal.id]);
        assert.deepEqual(kept.validatedAt, first.validatedAt);
        assert.deepEqual(kept.firstValidatedAt, first.firstValidatedAt);
        assert.equal(saved.checkpoints[0].completed, false);
        assert.equal(saved.status, 'completed');
        assert.ok(!saved.needsRevalidation);
        await validate(saved, saved.checkpoints[0], true);
        await validate(await level(targetId), (await level(targetId)).checkpoints[0], false);
        assert.ok(!(await level(targetId)).needsRevalidation);
        const file = await backup.export(a.context);
        protectedData = Object.fromEntries(
          ['weeklyPlans', 'goals', 'xpTransactions', 'dailyActivity', 'achievements'].map((key) => [
            key,
            fingerprint(file.data[key]),
          ]),
        );
      },
    );
    await t.test(
      'required additions trigger sticky review; deleting a pending checkpoint cannot clear it',
      async () => {
        const row = await level(targetId);
        h.clock.advance(1000);
        await cmd(
          edit(row, [
            ...definitions(row),
            { title: 'New required checkpoint', description: '', mandatory: true },
          ]),
        );
        let saved = await level(targetId);
        assert.equal(saved.needsRevalidation, true);
        assert.equal(saved.status, 'completed');
        assert.equal(new Date(saved.completedAt).toISOString(), targetDate);
        await assert.rejects(
          cmd({ type: 'revalidate-level', levelId: saved.id, confirm: true }),
          /every required/i,
        );
        const pending = saved.checkpoints.at(-1),
          deletion = await remove(
            edit(saved, definitions(saved).slice(0, -1), [pending.checkpointIdentity]),
          );
        assert.equal(deletion.preview.canConfirm, true);
        await deletion.confirm();
        saved = await level(targetId);
        assert.equal(saved.needsRevalidation, true);
        assert.equal((await level(laterCompletedId)).status, 'completed');
        assert.equal((await level(currentId)).status, 'current');
        await cmd({ type: 'revalidate-level', levelId: saved.id, confirm: true });
        assert.equal((await level(targetId)).needsRevalidation, false);
        await assert.rejects(
          cmd({ type: 'revalidate-level', levelId: saved.id, confirm: true }),
          /awaiting/i,
        );
      },
    );
    await t.test(
      'validated deletion is blocked; explicit invalidation permits one signed deletion retaining goals/tasks',
      async () => {
        let row = await level(targetId),
          first = row.checkpoints.find((cp) => cp.goalIds?.includes(goal.id));
        const blocked = await remove({
          type: 'delete-checkpoint',
          levelId: row.id,
          checkpointIdentity: first.checkpointIdentity,
        });
        assert.equal(blocked.preview.canConfirm, false);
        const history = first.firstValidatedAt;
        h.clock.advance(1000);
        await validate(row, first, false);
        row = await level(targetId);
        first = row.checkpoints.find((cp) => cp.id === first.id);
        assert.deepEqual(first.firstValidatedAt, history);
        assert.equal(row.needsRevalidation, true);
        await cmd(
          edit(row, [
            ...definitions(row),
            { title: 'Replacement required', description: '', mandatory: true },
          ]),
        );
        row = await level(targetId);
        await validate(row, row.checkpoints.at(-1), true);
        row = await level(targetId);
        const command = edit(
          row,
          definitions(row).filter((cp) => cp.checkpointIdentity !== first.checkpointIdentity),
          [first.checkpointIdentity],
        );
        await assert.rejects(cmd(command), /Preview/i);
        const deletion = await remove(command);
        assert.equal(deletion.preview.canConfirm, true);
        await deletion.confirm();
        assert.equal((await level(targetId)).needsRevalidation, true);
        const file = await backup.export(a.context);
        for (const key of Object.keys(protectedData))
          assert.equal(fingerprint(file.data[key]), protectedData[key], key + ' preserved');
      },
    );
    await t.test(
      'new backups round-trip sticky review and timestamps; existing V1/V2 inputs remain valid',
      async () => {
        const file = await backup.export(a.context);
        const preview = await backup.preview(file, b.context);
        await backup.restore(
          {
            backup: file,
            revision: preview.revision,
            digest: preview.digest,
            confirmation: 'REPLACE ALL DATA',
          },
          b.context,
        );
        const copy = await manager.structure(b.context),
          restored = copy.levels.find((row) => row.displayNumber === 1);
        assert.equal(restored.needsRevalidation, true);
        assert.equal(new Date(restored.completedAt).toISOString(), targetDate);
        assert.ok(restored.validationUpdatedAt);
        await backup.export(b.context);
        await backup.preview(old, b.context);
        await backup.preview(legacy, b.context);
        const bad = structuredClone(file);
        const badLevel = bad.data.roadmapLevels.find((row) => row.id === targetId);
        badLevel.needsRevalidation = 'false';
        await assert.rejects(backup.preview(bad, b.context), /field types|revalidation/i);
        await cmd({ type: 'revalidate-level', levelId: targetId, confirm: true });
        assert.equal((await level(currentId)).status, 'current');
        assert.equal((await level(laterCompletedId)).status, 'completed');
        assert.equal(new Date((await level(targetId)).completedAt).toISOString(), targetDate);
        const after = await backup.export(a.context);
        for (const key of Object.keys(protectedData))
          assert.equal(fingerprint(after.data[key]), protectedData[key]);
      },
    );
    await t.test(
      'ownership, strict payloads, stale revisions, mandatory protection and rollback remain enforced',
      async () => {
        const row = await level(targetId),
          before = fingerprint((await view()).levels);
        await assert.rejects(
          cmd(
            { type: 'edit-level', levelId: row.id, title: row.title, description: row.description },
            b.context,
          ),
          /not found/i,
        );
        const stale = { revision: (await view()).revision, command: edit(row, definitions(row)) };
        await cmd({
          type: 'edit-level',
          levelId: row.id,
          title: row.title,
          description: row.description,
          objectives: [],
        });
        await assert.rejects(manager.execute(stale, a.context), /changed/i);
        await assert.rejects(
          cmd(
            edit(
              row,
              definitions(row).map((cp) => ({ ...cp, mandatory: false })),
            ),
          ),
          /required/i,
        );
        await assert.rejects(
          cmd(
            edit(
              row,
              definitions(row).map((cp) => ({ ...cp, goalIds: [] })),
            ),
          ),
          /history and associations/i,
        );
        await assert.rejects(cmd(edit(row, [])), /membership/i);
        assert.equal((await level(currentId)).status, 'current');
        assert.notEqual(fingerprint((await view()).levels), before);
      },
    );
    await t.test(
      'existing roadmap V1/V2 imports remain supported and replacement clears review metadata',
      async () => {
        const oldPlan = require('../../docs/contracts/roadmap.v1.example.json');
        for (const file of [
          oldPlan,
          {
            schemaVersion: 2,
            roadmapId: 'isolated-edit-import',
            title: 'Synthetic import',
            years: [{ id: 'research', title: 'Research' }],
            levels: [
              {
                phase: 'preparation',
                yearId: null,
                title: 'Camp',
                description: '',
                objectives: [],
                checkpoints: [{ id: 'ready', title: 'Ready', required: true }],
              },
              {
                phase: 'research',
                yearId: 'research',
                title: 'Research',
                description: '',
                objectives: [],
                checkpoints: [],
              },
            ],
          },
        ]) {
          const preview = await importer.preview(file, b.context);
          await importer.confirm(
            {
              roadmap: preview.roadmap,
              revision: preview.revision,
              digest: preview.digest,
              confirmation: 'REPLACE ROADMAP',
            },
            b.context,
          );
          const replaced = await view(b.context);
          assert.equal(replaced.levels[0].status, 'current');
          assert.ok(
            replaced.levels.every((row) => !row.needsRevalidation && row.completedAt === null),
          );
          await backup.export(b.context);
        }
      },
    );
  },
);

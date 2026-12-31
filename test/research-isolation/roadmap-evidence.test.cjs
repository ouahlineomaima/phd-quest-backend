const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('./helpers.cjs');
test(
  'checkpoint evidence is independent; validation retains existing status-only eligibility',
  { timeout: 90000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('evidence-a@example.test'),
      b = await h.actor('evidence-b@example.test');
    const initialize = h.get(
        'modules/research-initialization/business/services/research-initialization.service',
        'ResearchInitializationService',
      ),
      manager = h.get(
        'modules/roadmap/business/services/roadmap-management.service',
        'RoadmapManagementService',
      ),
      goals = h.get('modules/goals/business/services/goals.service', 'GoalsService'),
      backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    await initialize.initialize(a.context);
    await initialize.chooseEmpty(b.context);
    const view = (context = a.context) => manager.structure(context),
      cmd = async (command, context = a.context) =>
        manager.execute({ revision: (await view(context)).revision, command }, context);
    const initial = await view(),
      camp = initial.levels[0],
      future = initial.levels[1],
      currentCp = camp.checkpoints[0],
      futureCp = future.checkpoints[0];
    const reference = (level, cp) => ({
      levelId: level.id,
      checkpointIdentity: cp.checkpointIdentity,
    });
    const unfinished = await goals.create(
        { title: 'Unfinished linked goal', type: 'research' },
        undefined,
        a.context,
      ),
      validated = await goals.create(
        { title: 'Validated linked goal', type: 'research' },
        undefined,
        a.context,
      );
    await goals.transition(validated.id, 'complete', undefined, a.context);
    await t.test(
      'current accepts none/unfinished/validated goals; locked rejects all three',
      async () => {
        for (const goalIds of [[], [unfinished.id], [validated.id]]) {
          for (const [level, cp] of [
            [camp, currentCp],
            [future, futureCp],
          ])
            await cmd({ type: 'link-goals', ...reference(level, cp), goalIds });
          await cmd({
            type: 'validate-checkpoint',
            ...reference(camp, currentCp),
            completed: true,
          });
          assert.equal((await view()).levels[0].checkpoints[0].completed, true);
          await assert.rejects(
            cmd({ type: 'validate-checkpoint', ...reference(future, futureCp), completed: true }),
            /current|historically completed/i,
          );
          await cmd({
            type: 'validate-checkpoint',
            ...reference(camp, currentCp),
            completed: false,
          });
        }
      },
    );
    await t.test(
      'current/locked notes add, edit and clear without changing validation or associations',
      async () => {
        for (const [level, cp] of [
          [camp, currentCp],
          [future, futureCp],
        ]) {
          const before = (await view()).levels.find((l) => l.id === level.id).checkpoints[0];
          for (const evidence of ['First reference', 'Updated reference', '']) {
            await cmd({ type: 'save-evidence', ...reference(level, cp), evidence });
            const saved = (await view()).levels.find((l) => l.id === level.id).checkpoints[0];
            assert.deepEqual(saved, { ...before, evidence });
          }
        }
        const input = {
          revision: (await view()).revision,
          command: { type: 'save-evidence', ...reference(future, futureCp), evidence: 'Stale' },
        };
        await cmd({ type: 'save-evidence', ...reference(future, futureCp), evidence: 'Latest' });
        await assert.rejects(manager.execute(input, a.context), /changed/i);
        await assert.rejects(
          cmd(
            { type: 'save-evidence', ...reference(future, futureCp), evidence: 'Foreign' },
            b.context,
          ),
          /not found/i,
        );
        await assert.rejects(
          cmd({
            type: 'save-evidence',
            ...reference(future, futureCp),
            evidence: 'x'.repeat(2001),
          }),
          /valid evidence/i,
        );
        await assert.rejects(
          cmd({
            type: 'save-evidence',
            ...reference(future, futureCp),
            evidence: '',
            completed: true,
          }),
          /Unknown roadmap/i,
        );
      },
    );
    await t.test(
      'historical evidence preserves dates, revalidation, progression, rewards and backups',
      async () => {
        for (const cp of (await view()).levels[0].checkpoints.filter((c) => c.mandatory))
          await cmd({ type: 'validate-checkpoint', ...reference(camp, cp), completed: true });
        await cmd({ type: 'complete-level', levelId: camp.id, confirm: true });
        await cmd({
          type: 'add-checkpoint',
          levelId: camp.id,
          title: 'Pending required evidence',
          mandatory: true,
        });
        const before = await view(),
          historical = before.levels[0],
          xpBefore = await h.connection.collection('xp_transactions').countDocuments({});
        await cmd({
          type: 'save-evidence',
          ...reference(camp, currentCp),
          evidence: 'Historical reference',
        });
        const saved = (await view()).levels[0];
        assert.equal(saved.needsRevalidation, true);
        assert.deepEqual(saved.completedAt, historical.completedAt);
        assert.deepEqual(saved.validationUpdatedAt, historical.validationUpdatedAt);
        assert.deepEqual(saved.checkpoints[0], {
          ...historical.checkpoints[0],
          evidence: 'Historical reference',
        });
        assert.equal(
          (await view()).levels.find((l) => l.status === 'current').id,
          before.levels.find((l) => l.status === 'current').id,
        );
        assert.equal(await h.connection.collection('xp_transactions').countDocuments({}), xpBefore);
        const file = await backup.export(a.context);
        assert.equal(
          file.data.roadmapLevels.find((l) => l.levelNumber === 0).checkpoints[0].evidence,
          'Historical reference',
        );
        await backup.preview(file, b.context);
      },
    );
  },
);

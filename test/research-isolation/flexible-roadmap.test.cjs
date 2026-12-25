const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const {
  fingerprint,
} = require('../../dist-auth/modules/roadmap/business/services/flexible-roadmap');
const {
  validateRoadmapImport,
} = require('../../dist-auth/modules/roadmap/business/services/roadmap-import-validation');
test(
  'flexible roadmap: guarded workspace integration and compatibility',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('flexible-a@example.test'),
      b = await h.actor('flexible-b@example.test');
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const initialization = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
    const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    const goals = h.get('modules/goals/business/services/goals.service', 'GoalsService');
    const importer = h.get(
      'modules/roadmap/business/services/roadmap-import.service',
      'RoadmapImportService',
    );
    const scope = { workspaceId: new Types.ObjectId(a.context.workspaceId) };
    const view = () => manager.structure(a.context);
    const command = async (command, context = a.context) =>
      manager.execute({ revision: (await manager.structure(context)).revision, command }, context);
    const deletion = async (command) => {
      const input = { revision: (await view()).revision, command };
      const preview = await manager.preview(input, a.context);
      return {
        input,
        preview,
        confirm: () =>
          manager.execute(input, a.context, { ...input, ...preview, confirmation: 'DELETE' }),
      };
    };
    let legacy, stable, first, future, goal;
    await t.test(
      'default initialization is V2; no read seeding; empty workspace remains empty',
      async () => {
        assert.equal((await view()).levels.length, 0);
        await initialization.initialize(a.context);
        stable = await view();
        assert.equal(stable.modelVersion, 2);
        assert.equal(stable.levels.length, 13);
        assert.equal(stable.years.length, 3);
        assert.equal(stable.levels[0].phase, 'preparation');
        assert.equal(stable.levels[0].yearId, null);
        await initialization.chooseEmpty(b.context);
        const empty = await manager.structure(b.context);
        assert.equal(empty.modelVersion, 2);
        assert.equal(empty.levels.length, 0);
        assert.equal(empty.years.length, 0);
      },
    );
    await t.test(
      'legacy migration preserves all original identities and history; rerun is a no-op',
      async () => {
        // Reconstruct only this synthetic fixture's pre-V2 fields, then use the normal explicit migration.
        await h.connection.collection('roadmap_state').deleteOne(scope);
        await h.connection
          .collection('roadmap_levels')
          .updateMany(scope, { $unset: { phase: '', yearId: '', order: '' } });
        legacy = await backup.export(a.context);
        assert.equal(legacy.schemaVersion, 1);
        const before = await h.connection
          .collection('roadmap_levels')
          .find(scope)
          .sort({ _id: 1 })
          .toArray();
        const preview = await manager.migrationPreview(a.context);
        assert.equal(preview.inventory.levels, 13);
        const result = await manager.migrate(
          { ...preview, confirmation: 'UPGRADE ROADMAP' },
          a.context,
        );
        assert.equal(result.migration.integrityVerified, true);
        const after = await h.connection
          .collection('roadmap_levels')
          .find(scope)
          .sort({ _id: 1 })
          .toArray();
        assert.equal(
          fingerprint(before),
          fingerprint(after.map(({ phase, yearId, order, ...row }) => row)),
        );
        const repeat = await manager.migrate(
          { ...preview, confirmation: 'UPGRADE ROADMAP' },
          a.context,
        );
        assert.equal(repeat.migration.noOp, true);
        assert.equal(repeat.revision, result.revision);
        stable = await view();
      },
    );
    await t.test(
      'API rejects unknown fields, cross-workspace IDs, stale revisions and unsigned deletion',
      async () => {
        const response = await a.client.request('/roadmap/commands', {
          revision: stable.revision,
          command: { type: 'add-year', title: 'Unsafe', workspaceId: b.context.workspaceId },
        });
        assert.equal(response.status, 400);
        first = stable.levels[0];
        future = stable.levels[6];
        await assert.rejects(
          command(
            { type: 'edit-level', levelId: first.id, title: 'Forged', description: '' },
            b.context,
          ),
          /not found/i,
        );
        await command({ type: 'add-year', title: 'Extension year' });
        await assert.rejects(
          manager.execute(
            { revision: stable.revision, command: { type: 'add-year', title: 'Stale' } },
            a.context,
          ),
          /changed/i,
        );
        await assert.rejects(command({ type: 'delete-level', levelId: future.id }), /Preview/i);
        assert.equal((await view()).years.length, 4);
      },
    );
    await t.test(
      'future planning derives progress without validation, advancement or rewards',
      async () => {
        const untouched = { relatedRoadmapLevel: null };
        await h.connection.transaction((session) =>
          goals.validateMetadata(untouched, session, a.context),
        );
        assert.deepEqual(untouched, { relatedRoadmapLevel: null });
        goal = await goals.create(
          { title: 'Synthetic linked goal', type: 'research', relatedRoadmapLevelId: future.id },
          undefined,
          a.context,
        );
        assert.equal(goal.relatedRoadmapLevel, future.levelNumber);
        await command({
          type: 'link-goals',
          levelId: future.id,
          checkpointIdentity: future.checkpoints[0].checkpointIdentity,
          goalIds: [goal.id],
        });
        await goals.transition(goal.id, 'complete', undefined, a.context);
        const linked = (await view()).levels.find((level) => level.id === future.id);
        assert.equal(linked.checkpoints[0].progress.percentage, 100);
        assert.equal(linked.checkpoints[0].completed, false);
        assert.equal(linked.status, 'locked');
        await assert.rejects(
          command({
            type: 'validate-checkpoint',
            levelId: future.id,
            checkpointIdentity: future.checkpoints[0].checkpointIdentity,
            completed: true,
          }),
          /current/i,
        );
        assert.equal(await h.connection.collection('xp_transactions').countDocuments(scope), 0);
        assert.equal(await h.connection.collection('daily_activity').countDocuments(scope), 0);
      },
    );
    await t.test(
      'protected deletion: level links, external references, validation and last required checkpoint',
      async () => {
        const linked = await deletion({ type: 'delete-level', levelId: future.id });
        assert.equal(linked.preview.canConfirm, false);
        assert.match(linked.preview.blockers.join(' '), /goal/i);
        const last = await deletion({
          type: 'delete-checkpoint',
          levelId: first.id,
          checkpointIdentity: first.checkpoints[0].checkpointIdentity,
        });
        assert.equal(last.preview.canConfirm, false);
        assert.match(last.preview.blockers.join(' '), /required/i);
        const meeting = {
          workspaceId: scope.workspaceId,
          checkpointRefs: [
            { levelNumber: future.levelNumber, checkpointId: future.checkpoints[0].id },
          ],
        };
        await h.connection.collection('supervisor_meetings').insertOne(meeting);
        const unresolved = await deletion({
          type: 'delete-checkpoint',
          levelId: future.id,
          checkpointIdentity: future.checkpoints[0].checkpointIdentity,
        });
        assert.match(unresolved.preview.blockers.join(' '), /unverified legacy/i);
        await h.connection.collection('supervisor_meetings').deleteOne({ _id: meeting._id });
        await command({
          type: 'validate-checkpoint',
          levelId: first.id,
          checkpointIdentity: first.checkpoints[0].checkpointIdentity,
          completed: true,
          evidence: 'Synthetic evidence',
        });
        await command({
          type: 'edit-checkpoint',
          levelId: first.id,
          checkpointIdentity: first.checkpoints[0].checkpointIdentity,
          title: 'Edited historical checkpoint',
          description: '',
          mandatory: true,
        });
        const edited = (await view()).levels.find((level) => level.id === first.id).checkpoints[0];
        assert.equal(edited.completed, true);
        assert.equal(edited.evidence, 'Synthetic evidence');
      },
    );
    await t.test('append eligibility, stable references and display renumbering', async () => {
      let state = await view();
      const year = state.years[0];
      await command({ type: 'add-level', yearId: year.id, title: 'Appended synthetic chapter' });
      state = await view();
      const appended = state.levels.find((level) => level.title === 'Appended synthetic chapter');
      assert.equal(appended.displayNumber, 5);
      assert.equal(appended.levelNumber, 13);
      assert.equal(appended.checkpoints.length, 0);
      assert.equal(
        state.levels.find((level) => level.id === future.id).levelNumber,
        future.levelNumber,
      );
      assert.equal(
        state.levels.find((level) => level.id === future.id).displayNumber,
        future.displayNumber + 1,
      );
      assert.equal(
        (await goals.list({}, undefined, undefined, a.context))[0].relatedRoadmapLevelId,
        future.id,
      );
      await command({
        type: 'add-checkpoint',
        levelId: appended.id,
        title: 'Required synthetic outcome',
        mandatory: true,
      });
      await command({
        type: 'add-checkpoint',
        levelId: appended.id,
        title: 'Optional synthetic outcome',
        mandatory: false,
      });
      state = await view();
      const optional = state.levels.find((level) => level.id === appended.id).checkpoints[1];
      await command({
        type: 'edit-checkpoint',
        levelId: appended.id,
        checkpointIdentity: optional.checkpointIdentity,
        title: 'Edited optional outcome',
        description: 'A synthetic description',
        mandatory: false,
      });
      const remove = await deletion({
        type: 'delete-checkpoint',
        levelId: appended.id,
        checkpointIdentity: optional.checkpointIdentity,
      });
      assert.equal(remove.preview.canConfirm, true);
      await remove.confirm();
      const removeLevel = await deletion({ type: 'delete-level', levelId: appended.id });
      assert.equal(removeLevel.preview.canConfirm, true);
      await removeLevel.confirm();
      assert.equal((await view()).levels.find((level) => level.id === future.id).id, future.id);
      assert.equal(
        (await view()).levels.find((level) => level.id === future.id).displayNumber,
        future.displayNumber,
      );
      const emptyYear = (await view()).years.at(-1);
      const removeYear = await deletion({ type: 'delete-year', yearId: emptyYear.id });
      assert.equal(removeYear.preview.canConfirm, true);
      await removeYear.confirm();
    });
    await t.test(
      'current completion requires required checkpoints; completed metadata remains editable',
      async () => {
        await assert.rejects(
          command({ type: 'complete-level', levelId: future.id, confirm: true }),
          /required|current/i,
        );
        // Preparation Camp has one required checkpoint in the retained default template.
        const camp = (await view()).levels.find((level) => level.id === first.id);
        for (const cp of camp.checkpoints.filter((cp) => cp.mandatory && !cp.completed))
          await command({
            type: 'validate-checkpoint',
            levelId: camp.id,
            checkpointIdentity: cp.checkpointIdentity,
            completed: true,
          });
        await command({ type: 'complete-level', levelId: camp.id, confirm: true });
        assert.equal(
          (await view()).levels.find((level) => level.id === camp.id).status,
          'completed',
        );
        await command({
          type: 'add-checkpoint',
          levelId: camp.id,
          title: 'Optional historical addition',
          mandatory: false,
        });
        assert.ok(!(await view()).levels.find((level) => level.id === camp.id).needsRevalidation);
        const blocked = await deletion({ type: 'delete-level', levelId: camp.id });
        assert.equal(blocked.preview.canConfirm, false);
      },
    );
    await t.test(
      'V2 backup round-trip remaps topology and goal identities; dangling references rejected',
      async () => {
        const file = await backup.export(a.context);
        assert.equal(file.schemaVersion, 2);
        assert.equal(file.counts.roadmapState, 1);
        const bad = structuredClone(file);
        bad.data.goals[0].relatedRoadmapLevelId = new Types.ObjectId().toString();
        await assert.rejects(backup.preview(bad, b.context), /validation|context/i);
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
        const restored = await backup.export(b.context);
        assert.equal(restored.schemaVersion, 2);
        assert.notEqual(
          restored.data.roadmapState[0].years[0].id,
          file.data.roadmapState[0].years[0].id,
        );
        assert.notEqual(restored.data.roadmapLevels[0].id, file.data.roadmapLevels[0].id);
        const restoredGoal = restored.data.goals[0];
        assert.ok(
          restored.data.roadmapLevels.some(
            (level) =>
              level.id === restoredGoal.relatedRoadmapLevelId &&
              level.levelNumber === restoredGoal.relatedRoadmapLevel,
          ),
        );
        assert.equal(restored.data.xpTransactions.length, file.data.xpTransactions.length);
      },
    );
    await t.test(
      'V1 backup reader converts on explicit restore; import V1/V2 reset with fresh identities',
      async () => {
        const preview = await backup.preview(legacy, b.context);
        await backup.restore(
          {
            backup: legacy,
            revision: preview.revision,
            digest: preview.digest,
            confirmation: 'REPLACE ALL DATA',
          },
          b.context,
        );
        assert.equal((await backup.export(b.context)).schemaVersion, 2);
        const old = require('../../docs/contracts/roadmap.v1.example.json');
        assert.equal((await validateRoadmapImport(old)).schemaVersion, 1);
        const legacyPreview = await importer.preview(old, b.context),
          previousCamp = (await manager.structure(b.context)).levels[0];
        await importer.confirm(
          {
            roadmap: legacyPreview.roadmap,
            revision: legacyPreview.revision,
            digest: legacyPreview.digest,
            confirmation: 'REPLACE ROADMAP',
          },
          b.context,
        );
        const legacyImported = await manager.structure(b.context);
        assert.equal(legacyImported.levels.length, 13);
        assert.equal(legacyImported.modelVersion, 2);
        assert.notEqual(legacyImported.levels[0].id, previousCamp.id);
        const file = {
          schemaVersion: 2,
          roadmapId: 'synthetic',
          title: 'Flexible import',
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
              title: 'Empty setup',
              description: '',
              objectives: [],
              checkpoints: [],
            },
          ],
        };
        const parsed = await validateRoadmapImport(file);
        assert.equal((await validateRoadmapImport(parsed)).levels.length, 2);
        const imported = await importer.preview(file, b.context);
        const before = (await manager.structure(b.context)).levels[0];
        await importer.confirm(
          { roadmap: imported.roadmap, ...imported, confirmation: 'REPLACE ROADMAP' },
          b.context,
        );
        const reset = await manager.structure(b.context);
        assert.equal(reset.modelVersion, 2);
        assert.equal(reset.levels.length, 2);
        assert.notEqual(reset.levels[0].id, before.id);
        assert.equal(reset.levels[0].status, 'current');
        assert.equal(reset.levels[1].checkpoints.length, 0);
        await assert.rejects(
          importer.confirm(
            { roadmap: imported.roadmap, ...imported, confirmation: 'REPLACE ROADMAP' },
            b.context,
          ),
          /changed|already/i,
        );
        assert.ok((await importer.preview(file, a.context)).blockers.length);
      },
    );
    await t.test(
      'empty completion, last-required demotion, full-completion activation and append-before-current refusal',
      async () => {
        let state = await manager.structure(b.context);
        const camp = state.levels[0],
          research = state.levels[1];
        await command(
          {
            type: 'validate-checkpoint',
            levelId: camp.id,
            checkpointIdentity: camp.checkpoints[0].checkpointIdentity,
            completed: true,
          },
          b.context,
        );
        await command({ type: 'complete-level', levelId: camp.id, confirm: true }, b.context);
        await assert.rejects(
          command({ type: 'complete-level', levelId: research.id, confirm: true }, b.context),
          /required/i,
        );
        await command(
          {
            type: 'add-checkpoint',
            levelId: research.id,
            title: 'A required outcome',
            mandatory: true,
          },
          b.context,
        );
        state = await manager.structure(b.context);
        const cp = state.levels[1].checkpoints[0];
        await assert.rejects(
          command(
            {
              type: 'edit-checkpoint',
              levelId: research.id,
              checkpointIdentity: cp.checkpointIdentity,
              title: cp.title,
              description: '',
              mandatory: false,
            },
            b.context,
          ),
          /last required/i,
        );
        await command(
          {
            type: 'validate-checkpoint',
            levelId: research.id,
            checkpointIdentity: cp.checkpointIdentity,
            completed: true,
          },
          b.context,
        );
        await command({ type: 'complete-level', levelId: research.id, confirm: true }, b.context);
        await command({ type: 'add-year', title: 'Later year' }, b.context);
        state = await manager.structure(b.context);
        const later = state.years.at(-1);
        await assert.rejects(
          command({ type: 'add-level', yearId: later.id, title: 'New research' }, b.context),
          /activation/i,
        );
        await command(
          { type: 'add-level', yearId: later.id, title: 'New research', activate: true },
          b.context,
        );
        state = await manager.structure(b.context);
        assert.equal(state.levels.at(-1).status, 'current');
        await assert.rejects(
          command(
            { type: 'add-level', yearId: state.years[0].id, title: 'Inserted before current' },
            b.context,
          ),
          /before existing research/i,
        );
      },
    );
    await t.test(
      'concurrent revision-bound edits commit only once; destructive preview rechecks revision',
      async () => {
        const state = await view();
        const input = {
          revision: state.revision,
          command: { type: 'add-year', title: 'Concurrent append' },
        };
        const results = await Promise.allSettled([
          manager.execute(input, a.context),
          manager.execute(input, a.context),
        ]);
        assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
        const year = (await view()).years.at(-1),
          remove = await deletion({ type: 'delete-year', yearId: year.id });
        await command({ type: 'rename-year', yearId: year.id, title: 'Updated after preview' });
        await assert.rejects(remove.confirm(), /changed/i);
        assert.ok((await view()).years.some((value) => value.id === year.id));
      },
    );
  },
);

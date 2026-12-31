const test = require('node:test'),
  assert = require('node:assert/strict');
const { coreHarness } = require('./helpers.cjs');
test(
  'optional level description persists, remains guarded, and round-trips backups',
  { timeout: 60000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('optional-description@example.test');
    const initialize = h.get(
      'modules/research-initialization/business/services/research-initialization.service',
      'ResearchInitializationService',
    );
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const backup = h.get('modules/backup/business/services/backup.service', 'BackupService');
    await initialize.chooseEmpty(a.context);
    const view = () => manager.structure(a.context),
      command = async (command) =>
        manager.execute({ revision: (await view()).revision, command }, a.context);
    await command({ type: 'setup' });
    await command({ type: 'add-year', title: 'Research' });
    await command({
      type: 'add-level',
      yearId: (await view()).years[0].id,
      title: 'Empty description',
    });
    const level = (await view()).levels[1];
    assert.equal(level.description, '');
    await command({ type: 'edit-level', levelId: level.id, title: 'Empty edited' });
    await command({
      type: 'edit-level',
      levelId: level.id,
      title: 'With description',
      description: 'Retain me',
    });
    await command({ type: 'edit-level', levelId: level.id, title: 'Retained' });
    assert.equal((await view()).levels[1].description, 'Retain me');
    const stale = (await view()).revision;
    await command({ type: 'edit-level', levelId: level.id, title: 'Cleared', description: '' });
    assert.equal((await view()).levels[1].description, '');
    await assert.rejects(
      manager.execute(
        { revision: stale, command: { type: 'edit-level', levelId: level.id, title: 'Stale' } },
        a.context,
      ),
      /changed/i,
    );
    const file = await backup.export(a.context);
    assert.equal(file.data.roadmapLevels.find((l) => l.title === 'Cleared').description, '');
    await backup.preview(file, a.context);
    const b = await h.actor('optional-other@example.test');
    await initialize.chooseEmpty(b.context);
    await assert.rejects(
      manager.execute(
        {
          revision: (await manager.structure(b.context)).revision,
          command: { type: 'edit-level', levelId: level.id, title: 'Foreign' },
        },
        b.context,
      ),
      /not found/i,
    );
  },
);

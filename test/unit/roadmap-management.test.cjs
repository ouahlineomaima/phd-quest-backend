const test = require('node:test'),
  assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const {
  parseRoadmapCommand,
} = require('../../dist/modules/roadmap/business/services/roadmap-command');
const {
  validateRoadmapV2,
} = require('../../dist/modules/roadmap/business/services/roadmap-import-v2');
const { defaultIslandStyle } = require('../../dist/modules/roadmap/business/services/island-style');
test('roadmap management strict command identities, styles and limits', () => {
  const id = randomUUID();
  for (const style of ['watchtower', 'observatory', 'temple', 'fortress'])
    assert.equal(
      parseRoadmapCommand({ type: 'rename-year', yearId: id, title: 'Year', islandStyle: style })
        .islandStyle,
      style,
    );
  for (const invalid of [
    { type: 'add-year', title: 'Year', islandStyle: 'castle' },
    { type: 'reorder-years', yearIds: [id, id] },
    { type: 'reorder-years', yearIds: Array.from({ length: 21 }, randomUUID) },
    { type: 'move-level', levelId: 'not-an-id', yearId: id },
    { type: 'reorder-levels', yearId: id, levelIds: ['a'.repeat(24)], status: 'completed' },
  ])
    assert.throws(() => parseRoadmapCommand(invalid));
});
test('optional styles preserve the V2 contract and deterministic legacy defaults', () => {
  const file = {
    schemaVersion: 2,
    roadmapId: 'unit-template',
    title: 'Unit template',
    years: [{ id: 'year-a', title: 'Research' }],
    levels: [
      {
        phase: 'preparation',
        yearId: null,
        title: 'Camp',
        description: '',
        objectives: [],
        checkpoints: [],
      },
    ],
  };
  assert.equal(validateRoadmapV2(file).years[0].islandStyle, defaultIslandStyle('year-a'));
  assert.equal(
    validateRoadmapV2({ ...file, years: [{ ...file.years[0], islandStyle: 'fortress' }] }).years[0]
      .islandStyle,
    'fortress',
  );
  assert.throws(() =>
    validateRoadmapV2({ ...file, years: [{ ...file.years[0], islandStyle: 'unsupported' }] }),
  );
  assert.equal(defaultIslandStyle('stable-year'), defaultIslandStyle('stable-year'));
});
test('level description can be omitted or blank without accepting invalid values', async () => {
  const edit = { type: 'edit-level', levelId: 'a'.repeat(24), title: 'Edited' };
  assert.equal(parseRoadmapCommand(edit).description, undefined);
  assert.equal(parseRoadmapCommand({ ...edit, description: '' }).description, '');
  assert.throws(() => parseRoadmapCommand({ ...edit, description: null }));
  assert.throws(() => parseRoadmapCommand({ ...edit, description: 'x'.repeat(3001) }));
  const {
    validateRoadmapImport,
  } = require('../../dist/modules/roadmap/business/services/roadmap-import-validation');
  const legacy = structuredClone(require('../../docs/contracts/roadmap.v1.example.json'));
  delete legacy.levels[0].description;
  legacy.levels[1].description = '';
  const v1 = await validateRoadmapImport(legacy);
  assert.ok(
    v1.levels
      .filter((l) => l.title === legacy.levels[0].title || l.title === legacy.levels[1].title)
      .every((l) => l.description === ''),
  );
  const v2 = {
    schemaVersion: 2,
    roadmapId: 'description',
    title: 'Optional description',
    years: [],
    levels: [
      { phase: 'preparation', yearId: null, title: 'Camp', objectives: [], checkpoints: [] },
    ],
  };
  assert.equal((await validateRoadmapImport(v2)).levels[0].description, '');
  await assert.rejects(
    validateRoadmapImport({ ...v2, levels: [{ ...v2.levels[0], description: null }] }),
  );
});

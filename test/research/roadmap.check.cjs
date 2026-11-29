const { test } = require('node:test');
const { legacyHarness } = require('../research-isolation/legacy.cjs');

const assert = require('node:assert/strict');

const {
  RoadmapService,
} = require('../../dist-auth/modules/roadmap/business/services/roadmap.service');
test('roadmap progression and restart regression', async () => {
  const own = await legacyHarness(),
    connection = own.connection,
    namespace = connection.name;
  let model;
  let service = own.app.get(RoadmapService);
  try {
    assert.equal((await service.list()).length, 13);
    await assert.rejects(service.complete(2), (e) => e.getStatus() === 409);
    await assert.rejects(service.complete(1), (e) => e.getStatus() === 409);
    await assert.rejects(
      service.checkpoint(2, 'chapter-2-review', { completed: true }),
      (e) => e.getStatus() === 409,
    );
    await service.checkpoint(0, 'research-environment-ready', { completed: true });
    await service.complete(0);
    await service.edit(1, 'My provisional direction');
    await service.checkpoint(1, 'chapter-1-review', {
      completed: true,
      evidence: 'Reviewed outcomes',
    });
    await service.checkpoint(1, 'chapter-1-review', { completed: false });
    assert.ok((await service.detail(1)).checkpoints[0].firstValidatedAt);
    await own.app.restart();
    model = connection.model('RoadmapLevel');

    service = own.app.get(RoadmapService);
    assert.equal((await service.detail(1)).description, 'My provisional direction');
    await assert.rejects(service.complete(1), (e) => e.getStatus() === 409);
    for (let number = 1; number <= 12; number++) {
      await service.checkpoint(number, `chapter-${number}-review`, { completed: true });
      await Promise.all([service.complete(number), service.complete(number)]);
    }
    assert.equal(await model.countDocuments(), 13);
    assert.equal((await service.list()).filter((l) => l.status === 'completed').length, 13);
    await assert.rejects(
      service.checkpoint(1, 'chapter-1-review', { completed: false }),
      (e) => e.getStatus() === 409,
    );
    assert.equal(await connection.collection('xp_transactions').countDocuments(), 0);
    console.log(
      'PASS roadmap: concurrent seed, preserved edits, correction, locked levels, mandatory checks, concurrent completion, all 12 levels, no XP.',
    );
  } finally {
    assert.equal(connection.name, namespace);
    assert.match(namespace, /^phd_quest_auth_test_[a-f0-9]{32}$/);
    await own.cleanup();
  }
});

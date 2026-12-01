const test = require('node:test');
const assert = require('node:assert/strict');
const { BSON } = require('../../scripts/research-migration/common.cjs');
const { graph } = require('../../scripts/research-migration/inspection.cjs');
test('shared task-reference contract accepts existing underscore IDs and rejects impossible calendar dates', () => {
  const rows = {
    weekly_plans: [
      { _id: new BSON.ObjectId(), weekId: '2026-11-15', tasks: [{ id: 'valid_task' }] },
    ],
    goals: [{ _id: new BSON.ObjectId(), linkedTaskIds: ['2026-11-15:valid_task'] }],
  };
  assert.equal(graph(rows).defects.length, 0);
  rows.weekly_plans[0].weekId = '2026-02-30';
  assert.ok(graph(rows).defects.includes('malformed-task-identity'));
});

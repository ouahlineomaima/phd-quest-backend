const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { BSON, RESEARCH } = require('../../scripts/research-migration/common.cjs');
const { verifyBackupFiles } = require('../../scripts/research-migration/recovery.cjs');
const { graph, transform } = require('../../scripts/research-migration/inspection.cjs');
const { catalogSignature } = require('../../scripts/research-migration/snapshot.cjs');
const selected = {
  workspaceId: new BSON.ObjectId().toHexString(),
  userId: new BSON.ObjectId().toHexString(),
};
function source() {
  const verified = verifyBackupFiles(process.env.MIGRATION_BACKUP_DIR),
    rows = {};
  for (const c of RESEARCH) {
    const bytes = fs.readFileSync(path.join(verified.root, 'backups/phd_quest', c + '.bson'));
    rows[c] = [];
    for (let o = 0; o < bytes.length;) {
      const n = bytes.readInt32LE(o);
      rows[c].push(BSON.deserialize(bytes.subarray(o, o + n)));
      o += n;
    }
  }
  return rows;
}
test('mapping: populated synthetic meeting/action/document links and skill evidence/history preserve all BSON and identities', () => {
  const rows = source(),
    now = new Date(),
    plan = rows.weekly_plans[0],
    level = rows.roadmap_levels[0],
    cp = level.checkpoints[0],
    goal = rows.goals[0],
    skill = rows.research_skills[0];
  rows.supervisor_meetings.push({
    _id: new BSON.ObjectId(),
    editVersion: 'synthetic-version',
    title: 'Synthetic historical meeting',
    scheduledAt: now,
    plannedDurationMinutes: 30,
    type: 'online',
    location: '',
    status: 'completed',
    supervisorIds: [String(rows.supervisors[0]._id)],
    goalIds: [String(goal._id)],
    checkpointRefs: [
      {
        levelNumber: level.levelNumber,
        checkpointId: cp.id,
        checkpointIdentity: cp.checkpointIdentity,
      },
    ],
    documents: [{ label: 'Synthetic notes', url: 'https://example.test/notes' }],
    notes: { agenda: '', discussion: '', feedback: '', decisions: '' },
    actions: [
      {
        id: randomUUID(),
        phase: 'post_meeting',
        title: 'Synthetic follow-up',
        description: '',
        dueDate: null,
        status: 'completed',
        linkedTaskIds: [plan.weekId + ':' + plan.tasks[0].id],
        createdAt: now,
        updatedAt: now,
      },
    ],
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  skill.proficiency = 1;
  skill.evidence = [
    {
      id: randomUUID(),
      title: 'Synthetic evidence',
      type: 'note',
      description: 'Preserved historical evidence',
      url: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  skill.proficiencyHistory = [
    {
      id: randomUUID(),
      fromLevel: 0,
      toLevel: 1,
      changedAt: now,
      justification: 'Synthetic demonstrated proficiency',
    },
  ];
  skill.updatedAt = now;
  assert.equal(graph(rows).defects.length, 0);
  for (const c of RESEARCH)
    for (const row of rows[c]) {
      const original = BSON.serialize(row),
        copied = transform(original, c, selected);
      delete copied.workspaceId;
      delete copied.userId;
      assert.ok(
        BSON.serialize(copied).equals(original),
        'Every source field and BSON value must survive',
      );
    }
});
test('mapping: precision-sensitive BSON numbers, dates and binary values are never promoted through JSON', () => {
  const original = BSON.serialize({
    _id: new BSON.ObjectId(),
    date: new Date('2026-11-01T12:00:00Z'),
    int: new BSON.Int32(7),
    long: BSON.Long.fromString('9223372036854775806'),
    decimal: BSON.Decimal128.fromString('1.000000000000000000000001'),
    double: new BSON.Double(7),
    binary: new BSON.Binary(Buffer.from([0, 255, 17]), 0),
    nested: [{ id: randomUUID(), value: null }],
  });
  const copied = transform(original, 'goals', selected);
  delete copied.workspaceId;
  assert.ok(BSON.serialize(copied).equals(original));
});
test('mapping: malformed cross-week task links are rejected even when a task ID exists elsewhere', () => {
  const rows = source();
  rows.goals[0].linkedTaskIds = ['2099-01-01:' + rows.weekly_plans[0].tasks[0].id];
  assert.ok(graph(rows).defects.includes('dangling-task'));
});
test('mapping: historical checkpoint generations stay unverified without title-based guessing', () => {
  const rows = source(),
    s = rows.research_skills[0],
    level = rows.roadmap_levels[0],
    cp = level.checkpoints[0];
  s.associations = [
    { sourceType: 'roadmap_checkpoint', sourceId: level.levelNumber + ':' + cp.id, targetLevel: 1 },
  ];
  assert.equal(graph(rows).defects.length, 0);
  assert.ok(graph(rows).warnings.includes('unverified-historical-checkpoint'));
  assert.equal(s.associations[0].checkpointIdentity, undefined);
});
test('mapping: compound index order is part of catalog identity even with identical names and fields', () => {
  const a = [
      {
        name: 'sample',
        options: {},
        info: {},
        indexes: [{ name: 'compound', key: { workspaceId: 1, date: 1 }, unique: true }],
      },
    ],
    b = [{ ...a[0], indexes: [{ ...a[0].indexes[0], key: { date: 1, workspaceId: 1 } }] }];
  assert.notEqual(catalogSignature(a), catalogSignature(b));
});

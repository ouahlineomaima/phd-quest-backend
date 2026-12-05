const test = require('node:test'),
  assert = require('node:assert/strict');
const { Types, model } = require('mongoose');
const { randomUUID } = require('node:crypto');
const {
  ACTIVITY_MODELS,
  ACTIVITY_INDEXES,
} = require('../../dist-auth/database/research-persistence.module');
const { ResearchPreviewService } = require('../../dist-auth/database/research-preview.service');
const {
  remapBackup,
} = require('../../dist-auth/modules/backup/business/services/backup-remapping');
test('level display copy preserves historical achievement backup definitions and records', async () => {
  const {
    AchievementsService,
  } = require('../../dist-auth/modules/achievements/business/services/achievements.service');
  const {
    ACHIEVEMENT_DEFINITIONS,
  } = require('../../dist-auth/modules/achievements/business/services/achievement-definitions');
  const definition = ACHIEVEMENT_DEFINITIONS.find((entry) => entry.code === 'first_level');
  assert.equal(definition.description, 'Confirm completion of your first research chapter.');
  const record = Object.freeze({
    ...definition,
    id: new Types.ObjectId().toString(),
    unlockedAt: '2026-12-01T12:00:00.000Z',
  });
  const session = {};
  const userId = new Types.ObjectId().toString();
  const research = {
    userId,
    workspaceId: new Types.ObjectId().toString(),
    identity: { userId, sessionId: new Types.ObjectId().toString() },
  };
  const service = new AchievementsService({
    list: async (transaction, scope) => {
      assert.equal(transaction, session);
      assert.equal(scope, research);
      return [record];
    },
  });
  const [displayed] = await service.list(session, research);
  assert.equal(displayed.description, 'Confirm completion of your first research level.');
  assert.deepEqual({ ...displayed, description: record.description }, record);
  assert.equal(record.description, definition.description);
});
test('empty uninitialized v1 workspaces cannot invent roadmap achievement history', () => {
  const {
    BACKUP_SECTIONS,
  } = require('../../dist-auth/modules/backup/persistence/interfaces/backup.interface');
  const {
    validateBackup,
  } = require('../../dist-auth/modules/backup/business/services/backup-validation');
  const {
    ACHIEVEMENT_DEFINITIONS,
  } = require('../../dist-auth/modules/achievements/business/services/achievement-definitions');
  const instant = '2026-11-29T12:00:00.000Z';
  const file = {
    application: 'phd-quest',
    schemaVersion: 1,
    exportedAt: instant,
    settings: { timezone: 'Africa/Casablanca', weeklyBaselineMinutes: 360 },
    counts: Object.fromEntries(BACKUP_SECTIONS.map((s) => [s, 0])),
    data: Object.fromEntries(BACKUP_SECTIONS.map((s) => [s, []])),
  };
  assert.ok(validateBackup(file, 'Africa/Casablanca'));
  for (const code of ['first_checkpoint', 'first_level']) {
    const bad = structuredClone(file);
    bad.counts.achievements = 1;
    bad.data.achievements = [
      {
        ...ACHIEVEMENT_DEFINITIONS.find((d) => d.code === code),
        id: new Types.ObjectId().toString(),
        createdAt: instant,
        updatedAt: instant,
        unlockedAt: instant,
      },
    ];
    assert.throws(() => validateBackup(bad, 'Africa/Casablanca'), { status: 400 });
  }
});
for (const { name, schema } of ACTIVITY_MODELS)
  test(name + ' requires immutable ObjectId user and workspace ownership', () => {
    const row = new (model('Mission2Contract' + name, schema))({});
    for (const field of ['userId', 'workspaceId']) {
      assert.equal(schema.path(field).instance, 'ObjectId');
      assert.equal(schema.path(field).options.immutable, true);
      assert.equal(row.validateSync().errors[field].kind, 'required');
    }
    assert.equal(schema.options.autoCreate, false);
    assert.equal(schema.options.autoIndex, false);
  });
test('activity idempotency and active-timer index contracts use the required scopes', () => {
  const unique = (collection) =>
    ACTIVITY_INDEXES.filter((i) => i.collection === collection && i.options.unique).map(
      (i) => i.key,
    );
  assert.deepEqual(unique('focus_sessions'), [{ sessionId: 1 }, { userId: 1 }]);
  assert.deepEqual(unique('xp_transactions'), [
    { userId: 1, workspaceId: 1, sourceType: 1, sourceId: 1 },
  ]);
  assert.deepEqual(unique('daily_activity'), [{ userId: 1, workspaceId: 1, date: 1 }]);
  assert.deepEqual(unique('achievements'), [{ userId: 1, workspaceId: 1, code: 1 }]);
});
test('preview proofs bind operation, authenticated user, destination, session, payload and revision', () => {
  const preview = new ResearchPreviewService({ value: { rateKey: '7'.repeat(64) } }),
    userId = new Types.ObjectId().toString();
  const context = {
    userId,
    workspaceId: new Types.ObjectId().toString(),
    identity: { userId, sessionId: new Types.ObjectId().toString() },
  };
  const proof = preview.proof('restore', context, { title: 'Synthetic' }, 0);
  assert.match(proof, /^[a-f0-9]{64}$/);
  assert.equal(preview.proof('restore', context, { title: 'Synthetic' }, 0), proof);
  for (const candidate of [
    preview.proof('import', context, { title: 'Synthetic' }, 0),
    preview.proof(
      'restore',
      { ...context, workspaceId: new Types.ObjectId().toString() },
      { title: 'Synthetic' },
      0,
    ),
    preview.proof(
      'restore',
      { ...context, identity: { ...context.identity, sessionId: new Types.ObjectId().toString() } },
      { title: 'Synthetic' },
      0,
    ),
    preview.proof('restore', context, { title: 'Modified' }, 0),
    preview.proof('restore', context, { title: 'Synthetic' }, 1),
  ])
    assert.notEqual(candidate, proof);
});
test('typed portable remapping preserves complete relationships, historical snapshots and unverified generations', () => {
  const id = () => new Types.ObjectId().toString(),
    p = id(),
    g = id(),
    category = id(),
    skill = id(),
    supervisor = id(),
    meeting = id(),
    generation = randomUUID(),
    missing = randomUUID();
  const data = {
    weeklyPlans: [
      {
        id: p,
        weekId: '2026-11-29',
        objectiveDetails: [{ id: 'old', goalId: g }],
        objectiveGoalMappings: [{ objectiveId: 'old', goalId: g }],
      },
    ],
    goals: [
      {
        id: g,
        linkedTaskIds: ['2026-11-29:read'],
        migrationSources: [
          { planId: p, originalGoalId: g, title: p, taskIds: ['2026-11-29:read'] },
        ],
      },
    ],
    roadmapLevels: [
      {
        id: id(),
        levelNumber: 0,
        checkpoints: [{ id: 'ready', checkpointIdentity: generation, goalIds: [g] }],
      },
    ],
    xpTransactions: [
      {
        id: id(),
        sourceId: '2026-11-29:read',
        metadata: { planId: p, weekId: '2026-11-29', taskId: 'read' },
      },
    ],
    dailyActivity: [
      { id: id(), events: [{ eventId: randomUUID(), planId: p, sourceId: '2026-11-29:read' }] },
    ],
    achievements: [],
    focusSessions: [{ id: id(), sessionId: randomUUID(), taskRef: '2026-11-29:read' }],
    supervisors: [{ id: supervisor }],
    supervisorMeetings: [
      {
        id: meeting,
        supervisorIds: [supervisor],
        goalIds: [g],
        checkpointRefs: [{ levelNumber: 0, checkpointId: 'ready', checkpointIdentity: generation }],
        actions: [{ id: id(), linkedTaskIds: ['2026-11-29:read'] }],
      },
    ],
    skillCategories: [{ id: category }],
    researchSkills: [
      {
        id: skill,
        categoryId: category,
        prerequisiteIds: [id()],
        evidence: [{ id: id(), description: g }],
        proficiencyHistory: [{ id: id(), fromLevel: 3, toLevel: 1 }],
        associations: [
          { sourceType: 'research_goal', sourceId: g },
          { sourceType: 'roadmap_checkpoint', sourceId: '0:ready', checkpointIdentity: generation },
          { sourceType: 'roadmap_checkpoint', sourceId: '0:ready', checkpointIdentity: missing },
          { sourceType: 'roadmap_checkpoint', sourceId: '0:legacy' },
        ],
      },
    ],
    skillTreeState: [{ id: '000000000000000000000003' }],
  };
  const original = JSON.stringify(data),
    a = remapBackup({ data }).data,
    b = remapBackup({ data }).data;
  assert.equal(JSON.stringify(data), original);
  for (const section of Object.keys(data))
    for (let i = 0; i < data[section].length; i++) {
      assert.notEqual(a[section][i].id, data[section][i].id);
      assert.notEqual(a[section][i].id, b[section][i].id);
    }
  assert.equal(a.weeklyPlans[0].objectiveDetails[0].goalId, a.goals[0].id);
  assert.equal(a.weeklyPlans[0].objectiveGoalMappings[0].goalId, a.goals[0].id);
  assert.equal(a.goals[0].migrationSources[0].planId, a.weeklyPlans[0].id);
  assert.equal(a.goals[0].migrationSources[0].originalGoalId, a.goals[0].id);
  assert.equal(a.goals[0].migrationSources[0].title, p);
  assert.equal(a.roadmapLevels[0].checkpoints[0].goalIds[0], a.goals[0].id);
  assert.equal(a.xpTransactions[0].metadata.planId, a.weeklyPlans[0].id);
  assert.equal(a.xpTransactions[0].sourceId, '2026-11-29:read');
  assert.equal(a.dailyActivity[0].events[0].planId, a.weeklyPlans[0].id);
  assert.notEqual(a.focusSessions[0].sessionId, data.focusSessions[0].sessionId);
  assert.notEqual(a.focusSessions[0].sessionId, b.focusSessions[0].sessionId);
  assert.equal(a.focusSessions[0].taskRef, '2026-11-29:read');
  assert.equal(a.supervisorMeetings[0].supervisorIds[0], a.supervisors[0].id);
  assert.equal(a.supervisorMeetings[0].goalIds[0], a.goals[0].id);
  const s = a.researchSkills[0],
    checkpoint = a.roadmapLevels[0].checkpoints[0];
  assert.equal(s.categoryId, a.skillCategories[0].id);
  assert.equal(s.associations[0].sourceId, a.goals[0].id);
  assert.equal(s.associations[1].checkpointIdentity, checkpoint.checkpointIdentity);
  assert.equal(
    a.supervisorMeetings[0].checkpointRefs[0].checkpointIdentity,
    checkpoint.checkpointIdentity,
  );
  assert.notEqual(s.associations[2].checkpointIdentity, checkpoint.checkpointIdentity);
  assert.equal(Object.hasOwn(s.associations[3], 'checkpointIdentity'), false);
  assert.equal(
    a.researchSkills.some((row) => row.id === s.prerequisiteIds[0]),
    false,
  );
  assert.deepEqual(s.evidence, data.researchSkills[0].evidence);
  assert.deepEqual(s.proficiencyHistory, data.researchSkills[0].proficiencyHistory);
  assert.deepEqual(a.supervisorMeetings[0].actions, data.supervisorMeetings[0].actions);
});

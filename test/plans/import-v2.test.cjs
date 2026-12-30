require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { ImportPlanDto } = require('../../dist/modules/weekly-plans/api/dtos/import-plan.dto');
const {
  validatePlan,
} = require('../../dist/modules/weekly-plans/business/services/plan-validation');
const {
  PlanningGoalsService,
} = require('../../dist/modules/weekly-plans/business/services/planning-goals.service');
const legacy = require('../../docs/contracts/weekly-plan.v1.example.json');
const { Types } = require('mongoose');
const { randomUUID } = require('node:crypto');
const context = {
  workspaceId: new Types.ObjectId().toString(),
  userId: new Types.ObjectId().toString(),
  identity: { userId: new Types.ObjectId().toString(), sessionId: new Types.ObjectId().toString() },
};
context.identity.userId = context.userId;
const input = () => {
  const p = structuredClone(legacy);
  delete p.objectives;
  return {
    ...p,
    schemaVersion: 2,
    goals: [
      { id: 'g-one', title: 'First goal' },
      { id: 'g-two', title: 'Second goal' },
    ],
    tasks: p.tasks.map((task) => ({ ...task, goalRefs: ['g-one', 'g-two'] })),
  };
};
const decode = (value) => {
  const dto = plainToInstance(ImportPlanDto, value);
  assert.deepEqual(validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }), []);
  return validatePlan(dto);
};
async function project(source, records = [], mappings, choices) {
  const plan = {
    ...structuredClone(legacy),
    _id: new Types.ObjectId(),
    schemaVersion: 1,
    objectives: [],
    objectiveDetails: [],
    goalMigrationVersion: 1,
    objectiveGoalMappings: [],
    importedGoalMappings: mappings,
    tasks: source.tasks.map(({ goalRefs, ...task }) => ({
      ...task,
      status: 'pending',
      actualMinutes: 0,
      completedAt: null,
      firstCompletedAt: null,
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const state = {
    plans: new Map([[plan.weekId, plan]]),
    originals: new Map(),
    moves: [],
    taskGoals: [],
    changes: [],
    issues: [],
  };
  const service = new PlanningGoalsService({
    records: async () => records,
    taskStates: async () => [],
    validateMetadata: async () => {},
  });
  const result = await service.project(
    {
      requestId: randomUUID(),
      kind: 'import',
      importedPlan: decode(source),
      importGoalResolutions: choices,
    },
    state,
    {},
    new Date(),
    context,
  );
  return { result, state, plan };
}
test('explicit version dispatch preserves v1 and accepts v2 task-only, standalone and multiple associations', async () => {
  decode(structuredClone(legacy));
  const p = input();
  decode(p);
  const { result } = await project(p);
  assert.equal(result.goals.length, 2);
  assert.ok(
    result.goals.every(
      (goal) =>
        goal.scope === 'weekly' &&
        goal.weekId === p.weekId &&
        goal.linkedTaskIds.length === p.tasks.length,
    ),
  );
  const empty = input();
  delete empty.goals;
  empty.tasks.forEach((task) => delete task.goalRefs);
  assert.equal((await project(empty)).result.goals.length, 0);
  const standalone = input();
  standalone.tasks = [];
  assert.equal((await project(standalone)).result.goals[0].linkedTaskIds.length, 0);
});
test('strict versions, duplicate IDs and limits reject incompatible fields and coercion', () => {
  for (const mutate of [
    (p) => (p.objectives = ['not v2']),
    (p) => (p.schemaVersion = 3),
    (p) => (p.goals[0].id = 'Bad ID'),
    (p) => (p.tasks[0].goalRefs = ['g-one', 'g-one']),
    (p) => (p.tasks[0].goalRefs = null),
    (p) => (p.goals = null),
  ]) {
    const p = input();
    mutate(p);
    assert.throws(() => decode(p));
  }
  const v1 = structuredClone(legacy);
  v1.tasks[0].goalRefs = ['g-one'];
  assert.throws(() => decode(v1));
  const duplicate = input();
  duplicate.goals[1].id = 'g-one';
  assert.throws(() => decode(duplicate));
});
test('repeat identity and additive links preserve saved metadata, progress and validation', async () => {
  const p = input(),
    first = await project(p);
  first.result.goals[0].description = 'Keep metadata';
  first.result.goals[0].status = 'completed';
  first.result.goals[0].completedAt = new Date().toISOString();
  p.goals[0].title = 'Changed incoming title';
  p.tasks[0].goalRefs = [];
  const repeat = await project(p, first.result.goals, first.plan.importedGoalMappings);
  assert.equal(first.result.importReview.savedTaskGoals[0].goals.length, 0);
  assert.equal(repeat.result.importReview.savedTaskGoals[0].goals.length, 2);
  assert.equal(repeat.result.goals.length, 2);
  assert.equal(repeat.result.goals[0].title, 'First goal');
  assert.equal(repeat.result.goals[0].description, 'Keep metadata');
  assert.equal(repeat.result.goals[0].status, 'completed');
  assert.deepEqual(repeat.result.goals[0].linkedTaskIds, first.result.goals[0].linkedTaskIds);
  assert.equal(repeat.result.importReview.goals[0].action, 'reuse');
});
test('duplicate titles demand decisions; reuse/skip and unresolved refs retain valid associations', async () => {
  const p = input(),
    first = await project(p),
    saved = first.result.goals;
  const pending = await project(p, saved);
  assert.equal(pending.state.issues.filter((row) => row.code === 'IMPORT_GOAL_DECISION').length, 2);
  p.tasks[0].goalRefs = ['g-one', 'g-two', 'unknown'];
  const resolved = await project(p, saved, undefined, [
    { sourceId: 'g-one', action: 'reuse', goalId: saved[0].id },
    { sourceId: 'g-two', action: 'skip' },
  ]);
  assert.equal(resolved.state.issues.length, 0);
  assert.equal(resolved.result.goals.length, 2);
  assert.equal(resolved.result.importReview.warnings.length, p.tasks.length + 1);
  assert.equal(resolved.result.importReview.associationCount, p.tasks.length);
  await assert.rejects(
    project(p, saved, undefined, [
      { sourceId: 'g-one', action: 'reuse', goalId: new Types.ObjectId().toString() },
    ]),
  );
});

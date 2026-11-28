const { test } = require('node:test');
const assert = require('node:assert/strict');
const { migrateObjectives } = require('../../dist/modules/goals/business/services/goal-migration');
const {
  goalScope,
  goalContainsDate,
  eligiblePromotions,
  validateGoalPeriod,
} = require('../../dist/modules/goals/business/services/goal-periods');
const { plan, goal } = require('./unified-goals.fixture.cjs');
test('goal scopes enforce actual dates, including calendar-boundary weeks and independent deadlines', () => {
  assert.equal(goalScope({ type: 'weekly' }), 'research');
  assert.equal(goalContainsDate({}, '2030-12-01'), true);
  const weekly = { scope: 'weekly', weekId: '2026-11-22' };
  validateGoalPeriod(weekly);
  assert.equal(goalContainsDate(weekly, '2026-11-28'), true);
  assert.equal(goalContainsDate(weekly, '2026-11-29'), false);
  const monthly = { scope: 'monthly', month: '2026-11' };
  validateGoalPeriod(monthly);
  assert.equal(goalContainsDate(monthly, '2026-11-30'), true);
  assert.equal(goalContainsDate(monthly, '2026-12-01'), false);
  assert.deepEqual(eligiblePromotions(weekly, ['2026-11-27', '2026-11-29']), [
    { scope: 'monthly', month: '2026-11' },
    { scope: 'research' },
  ]);
  assert.deepEqual(eligiblePromotions(weekly, ['2026-11-27', '2026-12-01']), [
    { scope: 'research' },
  ]);
  assert.deepEqual(eligiblePromotions({ scope: 'weekly', weekId: '2026-11-29' }, ['2026-11-30']), [
    { scope: 'research' },
  ]);
  for (const period of [
    { scope: 'weekly', weekId: '2026-11-23' },
    { scope: 'monthly', month: '2026-13' },
    { scope: 'monthly', month: '2026-11', weekId: '2026-11-22' },
    { scope: 'research', month: '2026-11' },
  ])
    assert.throws(() => validateGoalPeriod(period));
});
test('migration preserves objective validation, description, deliverable, explicit links and scoped identity', () => {
  const first = plan(),
    second = plan('222222222222222222222222', '2026-11-08');
  second.objectiveDetails[0].validatedAt = null;
  const source = { weeklyPlans: [first, second], goals: [] };
  const result = migrateObjectives(source);
  assert.equal(result.report.created, 2);
  assert.equal(result.report.conflicts.length, 0);
  assert.notEqual(result.goals[0].id, result.goals[1].id);
  const migrated = result.goals[0];
  assert.equal(migrated.scope, 'weekly');
  assert.equal(migrated.completedAt, first.objectiveDetails[0].validatedAt);
  assert.equal(migrated.firstCompletedAt, first.objectiveDetails[0].firstValidatedAt);
  assert.equal(migrated.description, first.objectiveDetails[0].description);
  assert.equal(migrated.deliverable, first.objectiveDetails[0].deliverable);
  assert.deepEqual(migrated.linkedTaskIds, ['2026-11-01:explicit-task']);
  assert.deepEqual(result.weeklyPlans[0].objectiveDetails, first.objectiveDetails);
  assert.deepEqual(result.weeklyPlans[0].tasks, first.tasks);
  assert.equal(source.weeklyPlans[0].goalMigrationVersion, undefined);
  const repeated = migrateObjectives(result);
  assert.equal(repeated.report.created, 0);
  assert.equal(repeated.report.changedPlans, 0);
  assert.deepEqual(repeated.goals, result.goals);
  assert.deepEqual(repeated.weeklyPlans, result.weeklyPlans);
});
test('broader and incompatible linked goals retain their meanings instead of collapsing weekly history', () => {
  const legacy = plan(),
    broader = goal({ linkedTaskIds: ['2026-11-01:explicit-task'] });
  legacy.objectiveDetails[0].goalId = broader.id;
  const result = migrateObjectives({ weeklyPlans: [legacy], goals: [broader] });
  assert.equal(result.report.created, 1);
  assert.deepEqual(result.goals[0], broader);
  assert.equal(result.goals[1].status, 'completed');
  assert.equal(result.goals[1].migrationSources[0].originalGoalId, broader.id);
  const compatible = goal({
    title: legacy.objectiveDetails[0].title,
    description: legacy.objectiveDetails[0].description,
    deliverable: legacy.objectiveDetails[0].deliverable,
    scope: 'weekly',
    weekId: legacy.weekId,
    month: null,
    status: 'completed',
    completedAt: legacy.objectiveDetails[0].validatedAt,
    firstCompletedAt: legacy.objectiveDetails[0].firstValidatedAt,
    linkedTaskIds: ['2026-11-01:explicit-task'],
  });
  const reused = migrateObjectives({ weeklyPlans: [legacy], goals: [compatible] });
  assert.equal(reused.report.reused, 1);
  assert.equal(reused.report.created, 0);
  assert.equal(reused.goals[0].id, compatible.id);
});
test('unassociated objectives stay manual and unresolved references block migration explicitly', () => {
  const legacy = plan();
  legacy.tasks[0].objectiveId = null;
  const manual = migrateObjectives({ weeklyPlans: [legacy], goals: [] });
  assert.deepEqual(manual.goals[0].linkedTaskIds, []);
  legacy.objectiveDetails[0].goalId = '444444444444444444444444';
  assert.match(
    migrateObjectives({ weeklyPlans: [legacy], goals: [] }).report.conflicts[0].reason,
    /missing Research Goal/,
  );
  legacy.tasks[0].objectiveId = 'missing';
  assert.ok(
    migrateObjectives({ weeklyPlans: [legacy], goals: [] }).report.conflicts.some((conflict) =>
      /missing legacy objective/.test(conflict.reason),
    ),
  );
});

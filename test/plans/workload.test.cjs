const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  forecastWorkload,
  estimationAccuracy,
} = require('../../dist/modules/weekly-plans/business/services/workload-calculations');
const accuracy = (factor = 2, tasks = 10, weeks = 2) =>
  estimationAccuracy({
    eligibleTaskCount: tasks,
    eligibleWeekCount: weeks,
    estimatedMinutes: 100,
    actualMinutes: 100 * factor,
  });
const pending = (estimatedMinutes, actualMinutes = 0) => ({
  estimatedMinutes,
  actualMinutes,
  status: 'pending',
});
const run = (tasks, capacity = 200, factor = 2, week = '2027-01-10') =>
  forecastWorkload(week, '2027-01-03', tasks, capacity, accuracy(factor));

test('sample requires both ten eligible tasks and two historical weeks', () => {
  assert.equal(accuracy(2, 9, 2).factor, null);
  assert.equal(accuracy(2, 10, 1).factor, null);
  assert.equal(accuracy(2, 10, 2).factor, 2);
  assert.equal(accuracy(2, 100, 1).sufficientData, false);
});
test('factor supports overestimation, accurate estimation and underestimation', () => {
  for (const [factor, deviation] of [
    [0.5, -50],
    [1, 0],
    [2, 100],
  ]) {
    assert.equal(accuracy(factor).deviationPercent, deviation);
    assert.equal(run([pending(100)], 200, factor).forecastMinutes, 100 * factor);
  }
});
test('future estimates multiply by the unrounded global factor', () => {
  const r = run([pending(100), pending(50)], 200, 1.23456789);
  assert.equal(r.forecastMinutes, 185.19);
  assert.equal(r.suggestedEstimatedBudgetMinutes, 162);
  assert.equal(r.actualMinutes, 0);
});
test('ongoing forecast includes each recorded minute once and clamps per-task remainder', () => {
  const r = run(
    [pending(100, 40), pending(10, 30), { ...pending(50, 60), status: 'completed' }],
    250,
    2,
    '2027-01-03',
  );
  assert.equal(r.actualMinutes, 130);
  assert.equal(r.remainingForecastMinutes, 160);
  assert.equal(r.forecastMinutes, 290);
  assert.equal(r.remainingCapacityMinutes, 120);
  assert.equal(r.suggestedEstimatedBudgetMinutes, 60);
  assert.equal(r.estimatedReductionMinutes, 20);
});
test('historical weeks have recorded statistics without forecasts or recommendations', () => {
  const r = run([pending(100, 80)], 0, 2, '2026-12-27');
  assert.equal(r.forecastMinutes, null);
  assert.equal(r.suggestedEstimatedBudgetMinutes, null);
  assert.equal(r.unavailableReason, 'historical');
  assert.deepEqual(r.warnings, []);
});
test('empty plans and zero capacity are safe', () => {
  const r = run([], 0);
  assert.equal(r.forecastMinutes, 0);
  assert.equal(r.suggestedEstimatedBudgetMinutes, 0);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(run([pending(1)], 0).warnings, [
    'ESTIMATED_OVER_CAPACITY',
    'FORECAST_OVER_CAPACITY',
  ]);
});
test('insufficient history preserves ordinary estimates and warnings without personalized values', () => {
  const r = forecastWorkload('2027-01-10', '2027-01-03', [pending(201, 8)], 200, accuracy(2, 9, 2));
  assert.equal(r.forecastMinutes, null);
  assert.equal(r.estimatedReductionMinutes, null);
  assert.equal(r.suggestedEstimatedBudgetMinutes, null);
  assert.equal(r.actualMinutes, 8);
  assert.deepEqual(r.warnings, ['ESTIMATED_OVER_CAPACITY']);
});
test('missing and invalid estimates do not invent a forecast; completed work needs no remaining estimate', () => {
  for (const estimate of [undefined, null, '30', 0, -1, NaN, Infinity, 1441]) {
    const r = run([pending(estimate)]);
    assert.equal(r.forecastMinutes, null);
    assert.equal(r.unavailableReason, 'missing-estimates');
  }
  const r = run([{ actualMinutes: 20, status: 'completed' }], 200, 2, '2027-01-03');
  assert.equal(r.forecastMinutes, 20);
});
test('exact and near-capacity forecasts do not warn', () => {
  assert.deepEqual(run([pending(100)], 110, 1.1).warnings, []);
  assert.deepEqual(run([pending(100)], 200).warnings, []);
  assert.deepEqual(run([pending(99)], 200).warnings, []);
  assert.deepEqual(run([pending(101)], 200).warnings, ['FORECAST_OVER_CAPACITY']);
  assert.deepEqual(run([pending(201)], 200, 0.5).warnings, ['ESTIMATED_OVER_CAPACITY']);
});
test('actual time beyond capacity does not suggest removing already-recorded work', () => {
  const r = run([{ ...pending(10, 300), status: 'completed' }], 200, 2, '2027-01-03');
  assert.equal(r.forecastMinutes, 300);
  assert.equal(r.remainingCapacityMinutes, 0);
  assert.equal(r.estimatedReductionMinutes, 0);
  assert.deepEqual(r.warnings, ['FORECAST_OVER_CAPACITY']);
});

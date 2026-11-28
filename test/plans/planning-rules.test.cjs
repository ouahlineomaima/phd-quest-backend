const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  weeklyPeriod,
  suggestedXp,
  workload,
  planningDigest,
} = require('../../dist/modules/weekly-plans/business/services/planning-rules');
test('duration XP suggestions preserve every approved boundary and started half-hour', () => {
  for (const [minutes, xp] of [
    [1, 2],
    [15, 2],
    [16, 5],
    [25, 5],
    [30, 5],
    [31, 8],
    [45, 8],
    [46, 10],
    [60, 10],
    [61, 15],
    [90, 15],
    [91, 20],
    [120, 20],
    [121, 25],
    [150, 25],
    [151, 30],
    [180, 30],
    [1440, 240],
  ])
    assert.equal(suggestedXp(minutes), xp);
  for (const value of [0, -1, 1.5, NaN, Infinity, 1441]) assert.throws(() => suggestedXp(value));
});
test('date-only weeks handle leap days, year edges and invalid calendar dates', () => {
  assert.deepEqual(weeklyPeriod('2027-01-01'), {
    weekId: '2026-12-27',
    startDate: '2026-12-27',
    endDate: '2027-01-02',
  });
  assert.equal(weeklyPeriod('2028-02-29').weekId, '2028-02-27');
  assert.throws(() => weeklyPeriod('2027-02-29'));
  assert.throws(() => weeklyPeriod('1900-01-01'));
});
test('workload includes all estimates and keeps actual time independent; fingerprints sort object keys', () => {
  const state = workload({
    tasks: [
      { estimatedMinutes: 300, actualMinutes: 800 },
      { estimatedMinutes: 90, actualMinutes: 0 },
    ],
  });
  assert.equal(state.plannedMinutes, 390);
  assert.equal(state.remainingMinutes, -30);
  assert.equal(state.actualMinutes, 800);
  assert.equal(state.legacyCapacity, true);
  assert.equal(planningDigest({ b: 1, a: 2 }), planningDigest({ a: 2, b: 1 }));
});

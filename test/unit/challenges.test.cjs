const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  challengeEligibility,
  challengeProgress,
  challengePeriod,
  challengeStatus,
  validateChallengeTarget,
  CHALLENGE_TEMPLATES,
} = require('../../dist/modules/challenges/business/services/challenge-policy');
const {
  trackChallenges,
} = require('../../dist/modules/challenges/business/services/challenge-tracking');
test('timer-only tracking stays metric-scoped and application-only commands do no challenge work', async () => {
  let count = 0,
    filter;
  const cursor = {
    sort() {
      return this;
    },
    limit(n) {
      assert.equal(n, 20);
      return this;
    },
    async toArray() {
      return [];
    },
  };
  const connection = {
    collection() {
      count++;
      return {
        find(query) {
          filter = query;
          return cursor;
        },
      };
    },
  };
  const context = { workspaceId: 'synthetic-workspace', userId: 'synthetic-user' };
  await trackChallenges(connection, null, context, new Date(), []);
  assert.equal(count, 0);
  await trackChallenges(connection, null, context, new Date(), ['focus']);
  assert.equal(count, 1);
  assert.deepEqual(filter.metric, { $in: ['focus'] });
});
test('versioned thresholds cover every tier, manual exclusion and precise Focus targets', () => {
  let accumulated = 0;
  for (let i = 0; i < 10; i++) accumulated = challengeProgress('focus', accumulated, 0.1);
  assert.equal(accumulated, 1);
  assert.equal(challengeProgress('focus', 0, 1500 / 3600000), 1500 / 3600000);
  const rows = {
    tasks: [20, 50, 100],
    focus: [10, 25, 50],
    xp: [200, 500, 1000],
    days: [14, 30, 60],
    goals: [5, 12, 25],
    checkpoints: [3, 6, 12],
  };
  for (const [metric, thresholds] of Object.entries(rows))
    for (let i = 0; i < 3; i++) {
      assert.equal(challengeEligibility(metric, thresholds[i]).prospectiveFreezes, i + 1);
      assert.equal(challengeEligibility(metric, thresholds[i] - 0.01).prospectiveFreezes, i);
      assert.equal(challengeEligibility(metric, 0).nextThreshold, thresholds[0]);
    }
  assert.equal(challengeEligibility('manual', 10000).prospectiveFreezes, 0);
  assert.equal(CHALLENGE_TEMPLATES.length, 6);
  validateChallengeTarget('focus', 10.25);
  assert.throws(() => validateChallengeTarget('tasks', 20.5));
  for (const target of [0, -1, NaN, Infinity, 10001])
    assert.throws(() => validateChallengeTarget('focus', target));
});
test('periods enforce real dates, inclusive deadlines, DST and 366-day bounds; status is independent of research', () => {
  const p = challengePeriod('2028-02-29', '2028-02-29', 'UTC');
  assert.equal(p.endAt - p.startAt, 86400000);
  assert.throws(() => challengePeriod('2027-02-29', '2027-03-01', 'UTC'));
  assert.throws(() => challengePeriod('2028-01-02', '2028-01-01', 'UTC'));
  assert.throws(() => challengePeriod('2026-01-01', '2027-01-02', 'UTC'));
  const dst = challengePeriod('2026-03-29', '2026-03-29', 'Europe/Paris');
  assert.equal(dst.endAt - dst.startAt, 23 * 3600000);
  const row = { ...p, status: 'active' };
  assert.equal(challengeStatus(row, new Date(p.startAt - 1)), 'upcoming');
  assert.equal(challengeStatus(row, p.startAt), 'active');
  assert.equal(challengeStatus(row, p.endAt), 'expired');
  assert.equal(challengeStatus({ ...row, status: 'completed' }, p.endAt), 'completed');
});

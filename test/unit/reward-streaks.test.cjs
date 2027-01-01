const test = require('node:test'),
  assert = require('node:assert/strict');
const { streaks } = require('../../dist/modules/daily-activity/business/services/streaks');
const {
  achievementProgress,
} = require('../../dist/modules/achievements/business/services/achievement-progress');
test('protected dates bridge without incrementing; active and ongoing dates remain authoritative', () => {
  const active = ['2026-12-14', '2026-12-15', '2026-12-18'];
  assert.deepEqual(streaks(active, '2026-12-18', ['2026-12-16', '2026-12-17']), {
    currentStreak: 3,
    longestStreak: 3,
  });
  assert.deepEqual(streaks(active, '2026-12-18'), { currentStreak: 1, longestStreak: 2 });
  assert.equal(
    streaks(['2026-12-14'], '2026-12-16', ['2026-12-15', '2026-12-16']).currentStreak,
    1,
  );
  assert.equal(streaks([], '2026-12-18', ['2026-12-17']).currentStreak, 0);
});
test('actual-day achievement progress retains the existing research-backup-compatible rule', () => {
  const value = achievementProgress(
    'seven_day_streak',
    {},
    { totalXp: 0, longestStreak: 7, longestActiveStreak: 2 },
  );
  assert.equal(value.current, 2);
  assert.equal(value.target, 7);
});

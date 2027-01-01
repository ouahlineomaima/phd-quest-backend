const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  streakReminder,
} = require('../../dist-auth/modules/daily-activity/business/services/personal-streak');
const base = {
  mode: 'daily',
  currentStreak: 3,
  reconciliationPending: false,
  activeToday: false,
  remainingRestDays: 1,
  currentWeek: { activeDays: 2, requiredDays: 4 },
};
test('daily reminders respect rest allowance and distinguish Freeze coverage', () => {
  assert.equal(streakReminder(base, 0, '2026-12-31').eligible, false);
  let p = { ...base, remainingRestDays: 0 };
  assert.equal(streakReminder(p, 0, '2026-12-31').eligible, true);
  assert.match(streakReminder(p, 1, '2026-12-31').title, /Freeze protection/);
  assert.equal(streakReminder({ ...p, activeToday: true }, 0, '2026-12-31').eligible, false);
  assert.equal(streakReminder({ ...p, currentStreak: 0 }, 0, '2026-12-31').eligible, false);
  assert.equal(
    streakReminder({ ...p, reconciliationPending: true }, 0, '2026-12-31').eligible,
    false,
  );
});
test('weekly reminder only near closing Saturday before qualification; completed/protected count is not activity', () => {
  const p = { ...base, mode: 'weekly' };
  assert.equal(streakReminder(p, 0, '2027-01-01').eligible, false);
  assert.equal(streakReminder(p, 0, '2027-01-02').eligible, true);
  assert.equal(
    streakReminder({ ...p, currentWeek: { activeDays: 4, requiredDays: 4 } }, 0, '2027-01-02')
      .eligible,
    false,
  );
  assert.match(streakReminder(p, 1, '2027-01-02').description, /One Streak Freeze/);
  assert.match(streakReminder(p, 0, '2027-01-02').title, /weekly streak is at risk/);
});

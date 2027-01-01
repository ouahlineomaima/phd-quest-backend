const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  personalStreakView,
} = require('../../dist-auth/modules/daily-activity/business/services/personal-streak');
async function view(today, days, restDays, mode = 'weekly', restUsed = 0) {
  let reads = 0;
  const c = {
    collection(name) {
      assert.equal(name, 'daily_activity');
      reads++;
      return {
        find() {
          return {
            limit(n) {
              assert.equal(n, 7);
              return { toArray: async () => days.map((date) => ({ date })) };
            },
          };
        },
      };
    },
  };
  const result = await personalStreakView(
    c,
    { workspaceId: '111111111111111111111111', userId: '111111111111111111111111' },
    new Date(today + 'T12:00:00Z'),
    'UTC',
    undefined,
    {
      policy: { mode, restDays },
      cursor: '2026-12-26',
      current: 1,
      longest: 2,
      restWeek: '2026-12-27',
      restUsed,
      segmentId: 'test',
    },
  );
  assert.equal(reads, 1);
  return result;
}
test('weekly rest is informational: closed inactive days only, never ongoing day', async () => {
  assert.equal((await view('2026-12-27', [], 3)).remainingRestDays, 3);
  assert.equal((await view('2026-12-28', [], 3)).remainingRestDays, 2);
  assert.equal((await view('2026-12-29', ['2026-12-29'], 3)).remainingRestDays, 1);
  assert.equal((await view('2026-12-30', [], 3)).remainingRestDays, 0);
  assert.equal((await view('2027-01-02', [], 3)).remainingRestDays, 0);
});
test('weekly zero allowance, fulfilled qualification and actual days stay unchanged', async () => {
  assert.equal((await view('2026-12-27', [], 0)).remainingRestDays, 0);
  const r = await view('2027-01-01', ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'], 3);
  assert.equal(r.remainingRestDays, 2);
  assert.equal(r.currentWeek.activeDays, 4);
  assert.equal(r.currentStreak, 1);
});
test('daily rest remains based on authoritative consumption and resets Sunday', async () => {
  assert.equal((await view('2026-12-30', [], 3, 'daily', 2)).remainingRestDays, 1);
  assert.equal((await view('2027-01-03', [], 3, 'daily', 3)).remainingRestDays, 3);
});

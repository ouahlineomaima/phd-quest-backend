const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  defaultPreferences,
  defaultReminderSettings,
  validateReminderSettings,
  reminderSettings,
  reminderChannels,
  reminderQuiet,
  scheduledTime,
  reminderPolicyVersion,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
test('clarified defaults and strict bounded reminder settings', () => {
  const s = defaultReminderSettings('UTC');
  assert.equal(s.rules.tasks.time, '18:00');
  assert.equal(s.rules.streak.time, '21:00');
  assert.equal(s.rules.weekly.time, '18:00');
  assert.deepEqual(s.rules.goals.leadMinutes, [1440]);
  assert.deepEqual(s.rules.meetings.leadMinutes, [1440, 60]);
  assert.deepEqual(s.rules.competitions.leadMinutes, [1440]);
  assert.equal(validateReminderSettings(s), s);
  for (const change of [
    (x) => (x.enabled = 'true'),
    (x) => (x.timezone = 'Invalid/Zone'),
    (x) => (x.rules.tasks.time = '24:00'),
    (x) => (x.rules.meetings.leadMinutes = [1, 2, 3, 4]),
    (x) => (x.rules.meetings.leadMinutes = [60, 60]),
    (x) => (x.rules.goals.leadMinutes = [0]),
    (x) => (x.rules.goals.channels.email = 'true'),
    (x) => (x.rules.tasks.extra = true),
  ]) {
    const v = structuredClone(s);
    change(v);
    assert.throws(() => validateReminderSettings(v));
  }
});
test('minute-level local time, optional quiet windows and DST use scheduling timezone', () => {
  const p = defaultPreferences('u', 'w');
  p.reminderSettings = defaultReminderSettings('America/New_York');
  assert.equal(
    scheduledTime('2027-03-14', '02:37', 'America/New_York').toISOString(),
    '2027-03-14T07:00:00.000Z',
  );
  assert.equal(
    scheduledTime('2027-11-07', '01:37', 'America/New_York').toISOString(),
    '2027-11-07T05:37:00.000Z',
  );
  assert.equal(
    scheduledTime('2026-12-28', '18:17', 'Asia/Kathmandu').toISOString(),
    '2026-12-28T12:32:00.000Z',
  );
  p.reminderSettings.quietStart = '22:15';
  p.reminderSettings.quietEnd = '08:10';
  assert.equal(reminderQuiet(new Date('2026-12-28T03:14Z'), p), false);
  assert.equal(reminderQuiet(new Date('2026-12-28T03:15Z'), p), true);
  p.reminderSettings.quietEnabled = false;
  assert.equal(reminderQuiet(new Date('2026-12-28T03:15Z'), p), false);
});
test('per-kind delivery intersects global permissions and legacy settings normalize safely', () => {
  const p = defaultPreferences('u', 'w');
  p.reminderSettings = defaultReminderSettings('UTC');
  p.reminderSettings.rules.meetings.channels.email = true;
  assert.equal(reminderChannels(p, 'meetings').email, false);
  p.categories.reminders.email = true;
  assert.equal(reminderChannels(p, 'meetings').email, true);
  assert.equal(reminderChannels(p, 'tasks').email, false);
  const version = reminderPolicyVersion(p, 'tasks');
  p.reminderSettings.rules.meetings.time = '19:01';
  assert.equal(reminderPolicyVersion(p, 'tasks'), version);
  p.reminderSettings.enabled = false;
  assert.equal(Object.values(reminderChannels(p, 'meetings')).some(Boolean), false);
  delete p.reminderSettings;
  p.version = 2;
  p.dailyHour = 17;
  p.leadMinutes = 120;
  assert.equal(reminderSettings(p, 'Europe/Paris').rules.tasks.time, '17:00');
  assert.deepEqual(reminderSettings(p, 'Europe/Paris').rules.meetings.leadMinutes, [120]);
});

const test = require('node:test'),
  assert = require('node:assert/strict');
const { roadmapDate } = require('../../dist/modules/roadmap/business/services/roadmap-deadlines');
const {
  defaultPreferences,
  defaultReminderSettings,
  reminderSettings,
  validateReminderSettings,
  validatePreferences,
} = require('../../dist/modules/notifications/business/services/notification-policy');
test('date-only validation and legacy reminder settings retain safe defaults', () => {
  assert.equal(roadmapDate(null), null);
  assert.equal(roadmapDate('2028-02-29'), '2028-02-29');
  for (const value of ['2027-02-29', '2026-13-01', '2027-01-01T00:00:00Z', '', 0])
    assert.throws(() => roadmapDate(value));
  const p = defaultPreferences('u', 'w');
  p.reminderSettings = defaultReminderSettings('Africa/Casablanca');
  delete p.reminders.levels;
  delete p.reminders.defense;
  delete p.reminderSettings.rules.levels;
  delete p.reminderSettings.rules.defense;
  const { _id, userId, workspaceId, ...input } = p;
  void _id;
  void userId;
  void workspaceId;
  validatePreferences(input);
  const normalized = reminderSettings(p);
  assert.deepEqual(normalized.rules.levels.leadMinutes, [10080, 1440]);
  assert.deepEqual(normalized.rules.defense.leadMinutes, [43200, 10080]);
  assert.deepEqual(normalized.rules.defense.channels, {
    inApp: true,
    desktop: false,
    email: false,
    push: false,
  });
  validateReminderSettings(normalized);
  const malformed = structuredClone(normalized);
  malformed.rules.levels = null;
  assert.throws(() => validateReminderSettings(malformed));
  const bad = structuredClone(normalized);
  bad.rules.goals.leadMinutes = [43200];
  assert.throws(() => validateReminderSettings(bad));
});

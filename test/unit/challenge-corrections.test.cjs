const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  manualChallengeFields,
} = require('../../dist/modules/challenges/business/services/challenge-policy');
test('manual modes validate independently and preserve legacy targets without inventing units', () => {
  assert.deepEqual(manualChallengeFields({ metric: 'manual', manualMode: 'simple' }), {
    target: 1,
    manualMode: 'simple',
    manualUnit: '',
  });
  assert.deepEqual(
    manualChallengeFields({
      metric: 'manual',
      manualMode: 'measurable',
      target: 0.5,
      manualUnit: ' papers ',
    }),
    { target: 0.5, manualMode: 'measurable', manualUnit: 'papers' },
  );
  assert.deepEqual(
    manualChallengeFields(
      { metric: 'manual', manualMode: 'simple' },
      { metric: 'manual', target: 20 },
    ),
    { target: 20 },
  );
  for (const input of [
    { metric: 'manual', manualMode: 'simple', target: 20 },
    { metric: 'manual', manualMode: 'measurable', target: 2 },
    { metric: 'manual', manualMode: 'measurable', target: 0, manualUnit: 'papers' },
    { metric: 'tasks', target: 20, manualMode: 'simple' },
  ])
    assert.throws(() => manualChallengeFields(input));
});

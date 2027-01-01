const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  competitionRewardRules,
  tiedReward,
  COMPETITION_MINIMUM,
} = require('../../dist/modules/competitions/business/services/competition-reward-policy');
test('versioned competition rewards retain integer limits, explicit stakes consent and metric units', () => {
  assert.deepEqual(COMPETITION_MINIMUM, { tasks: 20, focus: 36000, xp: 200, streak: 14, goals: 5 });
  assert.equal(competitionRewardRules({ metric: 'xp' }).mode, 'classic');
  assert.equal(competitionRewardRules({ metric: 'xp' }).rewardPolicy.minimum, 200);
  for (const rewards of [
    [6, 1, 0],
    [1.5, 0, 0],
    [-1, 0, 0],
    [1, 2],
  ])
    assert.throws(() => competitionRewardRules({ metric: 'xp', rewards }));
  assert.throws(() => competitionRewardRules({ metric: 'xp', mode: 'high-stakes' }), /consent/);
  assert.throws(() => competitionRewardRules({ metric: 'xp', lastPlacePenalty: true }), /Classic/);
  assert.throws(
    () =>
      competitionRewardRules({
        metric: 'focus',
        mode: 'high-stakes',
        acceptHighStakes: true,
        lastPlacePenalty: false,
      }),
    /includes/,
  );
  assert.equal(
    competitionRewardRules({ metric: 'xp', mode: 'high-stakes', acceptHighStakes: true })
      .rewardPolicy.lastPlacePenalty,
    true,
  );
  const agreement = {
    version: 'competition-rewards-v1',
    allocations: [3, 2, 1],
    minimum: 200,
    lastPlacePenalty: false,
  };
  assert.deepEqual(
    competitionRewardRules(
      { metric: 'xp', mode: 'high-stakes', acceptHighStakes: true, lastPlacePenalty: false },
      agreement,
    ).rewardPolicy,
    agreement,
  );
});
test('ties consume occupied ranking slots and waive indivisible remainders without redistribution', () => {
  assert.equal(tiedReward([3, 2, 1], 1, 2), 2);
  assert.equal(tiedReward([3, 2, 1], 2, 2), 1);
  assert.equal(tiedReward([3, 2, 1], 3, 2), 0);
  assert.equal(tiedReward([3, 2, 1], 4, 1), 0);
  assert.equal(tiedReward([6, 0, 0], 1, 7), 0);
});

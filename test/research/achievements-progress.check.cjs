const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  achievementProgress,
} = require('../../dist-auth/modules/achievements/business/services/achievement-progress');

test('locked progress uses exact eligibility evidence, best streak and bounded distinct history', () => {
  const facts = { distinctTasks: 3, plan: true, goal: false, checkpoint: false, level: false };
  const summary = { totalXp: 40, longestStreak: 5 };
  for (const [code, current, target] of [
    ['first_task', 1, 1],
    ['ten_tasks', 3, 10],
    ['hundred_xp', 40, 100],
    ['seven_day_streak', 5, 7],
    ['first_plan', 1, 1],
    ['first_goal', 0, 1],
    ['first_checkpoint', 0, 1],
    ['first_level', 0, 1],
  ]) {
    const progress = achievementProgress(code, facts, summary);
    assert.equal(progress.current, current);
    assert.equal(progress.target, target);
    assert.equal(progress.percentage, Math.round((current / target) * 100));
  }
  assert.equal(achievementProgress('unknown', facts, summary), null);
});

test(
  'saved planning/task operations evaluate automatically; reads and recompletion preserve unlocks and XP',
  { timeout: 120000 },
  async () => {
    const h = await coreHarness();
    try {
      const { client } = await h.actor('review08@example.test');
      const request = async (path, body, method) => {
        const response = await client.request(path, body, method ? { method } : {});
        assert.ok(response.status >= 200 && response.status < 300, JSON.stringify(response));
        return response.body;
      };
      await request('/research/initialization', {});
      let records = await request('/achievements');
      assert.equal(records.length, 8);
      assert.ok(records.every((record) => !record.unlockedAt && record.progress.current === 0));
      const preview = await request('/weekly-plans/planning/preview', {
        kind: 'create-plan',
        requestId: randomUUID(),
        date: '2026-12-06',
        plan: {
          title: 'Isolated achievement evidence',
          tasks: [
            {
              id: 'zero',
              date: '2026-12-06',
              title: 'Zero XP research',
              estimatedMinutes: 10,
              xpReward: 0,
              priority: 'medium',
              isOptional: false,
              deliverable: 'Notes',
            },
            {
              id: 'paid',
              date: '2026-12-06',
              title: 'Research milestone',
              estimatedMinutes: 60,
              xpReward: 100,
              priority: 'high',
              isOptional: false,
              deliverable: 'Findings',
            },
          ],
        },
      });
      const result = await request('/weekly-plans/planning/confirm', {
        command: preview.command,
        revision: preview.revision,
        digest: preview.digest,
      });
      records = await request('/achievements');
      assert.ok(records.find((row) => row.code === 'first_plan').unlockedAt);
      const plan = result.plans[0];
      const taskPath = '/weekly-plans/' + plan.id + '/tasks/zero';
      await request(taskPath + '/complete', { actualMinutes: 10 }, 'PATCH');
      records = await request('/achievements');
      assert.ok(records.find((row) => row.code === 'first_task').unlockedAt);
      assert.equal(records.find((row) => row.code === 'ten_tasks').progress.current, 1);
      assert.equal(records.find((row) => row.code === 'hundred_xp').progress.current, 0);
      await request(
        '/weekly-plans/' + plan.id + '/tasks/paid/complete',
        { actualMinutes: 60 },
        'PATCH',
      );
      const before = await request('/backup/export');
      const confirmed = await request('/achievements');
      assert.ok(confirmed.find((row) => row.code === 'hundred_xp').unlockedAt);
      assert.equal(confirmed.find((row) => row.code === 'ten_tasks').progress.current, 2);
      await request('/achievements');
      assert.deepEqual(
        (await request('/backup/export')).data,
        before.data,
        'Reads never mutate achievement or XP records',
      );
      await request(taskPath + '/reopen', {}, 'PATCH');
      await request(taskPath + '/complete', {}, 'PATCH');
      await request(taskPath + '/complete', {}, 'PATCH');
      const after = await request('/achievements');
      assert.deepEqual(
        after.map((row) => [row.code, row.unlockedAt]),
        confirmed.map((row) => [row.code, row.unlockedAt]),
      );
      assert.equal(after.find((row) => row.code === 'ten_tasks').progress.current, 2);
      assert.deepEqual(
        (await request('/backup/export')).data.xpTransactions,
        before.data.xpTransactions,
      );
    } finally {
      await h.close();
    }
  },
);

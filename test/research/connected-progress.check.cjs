const { reserveDatabase, releaseDatabase } = require('../safety/owned-database.cjs');
const assert = require('node:assert/strict'),
  { randomUUID } = require('node:crypto');
require('reflect-metadata');
const { NestFactory } = require('@nestjs/core'),
  { Module } = require('@nestjs/common'),
  { ConfigModule } = require('@nestjs/config');
const { DatabaseModule } = require('../../dist/database/database.module'),
  { BackupModule } = require('../../dist/modules/backup/backup.module'),
  { validateEnvironment } = require('../../dist/config/environment');
const createOwned = async (uri) => {
  await reserveDatabase(uri);
  class Owned {}
  Module({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        load: [() => validateEnvironment({ ...process.env, MONGODB_URI: uri })],
      }),
      DatabaseModule,
      BackupModule,
    ],
  })(Owned);
  return NestFactory.createApplicationContext(Owned, { logger: false });
};
const load = (file, name) => require('../../dist/' + file)[name],
  Goal = load('modules/goals/business/services/goals.service', 'GoalsService'),
  Roadmap = load('modules/roadmap/business/services/roadmap.service', 'RoadmapService'),
  Plans = load('modules/weekly-plans/business/services/weekly-plans.service', 'WeeklyPlansService'),
  Tasks = load(
    'modules/weekly-plans/business/services/task-progress.service',
    'TaskProgressService',
  ),
  Backup = load('modules/backup/business/services/backup.service', 'BackupService'),
  Importer = load(
    'modules/roadmap/business/services/roadmap-import.service',
    'RoadmapImportService',
  ),
  Gam = load('modules/gamification/business/services/gamification.service', 'GamificationService');
const names = Array.from(
    { length: 2 },
    () => 'phd_quest_links_validation_' + randomUUID().replaceAll('-', ''),
  ),
  uris = names.map((name) => {
    const uri = new URL(process.env.MONGODB_URI);
    uri.pathname = '/' + name;
    return uri.toString();
  });
let source, target;
(async () => {
  try {
    source = await createOwned(uris[0]);
    const goals = source.get(Goal),
      roadmap = source.get(Roadmap),
      plans = source.get(Plans),
      tasks = source.get(Tasks),
      backup = source.get(Backup),
      importer = source.get(Importer),
      gam = source.get(Gam);
    await roadmap.checkpoint(0, 'research-environment-ready', { completed: true });
    await roadmap.complete(0);
    const example = require('../../docs/contracts/weekly-plan.v1.example.json');
    const first = {
      ...structuredClone(example),
      weekId: '2026-11-15',
      startDate: '2026-11-15',
      endDate: '2026-11-21',
      title: 'First owned week',
    };
    first.tasks = [
      {
        ...example.tasks[0],
        id: 'shared',
        title: 'First shared ID',
        date: first.startDate,
        xpReward: 10,
      },
      {
        ...example.tasks[0],
        id: 'optional',
        title: 'Optional linked task',
        date: first.startDate,
        xpReward: 0,
        isOptional: true,
      },
    ];
    const second = {
      ...structuredClone(first),
      weekId: '2026-11-22',
      startDate: '2026-11-22',
      endDate: '2026-11-28',
      title: 'Second owned week',
    };
    second.tasks = [
      { ...first.tasks[0], date: second.startDate, title: 'Second shared ID', xpReward: 20 },
    ];
    const p1 = await plans.confirm(first),
      p2 = await plans.confirm(second),
      s1 = '2026-11-15:shared',
      s2 = '2026-11-22:shared',
      opt = '2026-11-15:optional';
    const manual = await goals.create({ title: 'Manual completed', type: 'research' }),
      active = await goals.create({ title: 'Manual active', type: 'monthly' });
    await goals.transition(manual.id, 'complete');
    const old = await backup.export();
    assert.ok(
      old.data.goals
        .filter((g) => [manual.id, active.id].includes(g.id))
        .every((g) => !Object.hasOwn(g, 'linkedTaskIds')),
    );
    // Legacy files omit this optional field; imported Weekly Goals now legitimately use [].
    for (const goal of old.data.goals) delete goal.linkedTaskIds;
    assert.ok(
      old.data.roadmapLevels.every((l) => l.checkpoints.every((c) => !Object.hasOwn(c, 'goalIds'))),
    );
    assert.equal((await goals.list({})).find((g) => g.id === active.id).progress.percentage, null);
    const a = await goals.create({ title: 'Two weeks', type: 'research', linkedTaskIds: [s1, s2] }),
      b = await goals.create({ title: 'Shared first task', type: 'weekly', linkedTaskIds: [s1] });
    assert.equal(a.progress.total, 2);
    assert.equal(a.progress.percentage, 0);
    assert.equal(b.progress.total, 1);
    for (const refs of [[s1, s1], ['shared'], ['2026-11-15:missing'], null])
      await assert.rejects(goals.edit(a.id, { linkedTaskIds: refs }), (e) => e.getStatus() === 400);
    for (const refs of [[a.id, a.id], ['bad'], ['0'.repeat(24)]])
      await assert.rejects(
        roadmap.linkGoals(1, 'chapter-1-review', refs),
        (e) => e.getStatus() === 400,
      );
    await assert.rejects(
      roadmap.linkGoals(2, 'chapter-2-review', [a.id]),
      (e) => e.getStatus() === 409,
    );
    await roadmap.linkGoals(1, 'chapter-1-review', [a.id, manual.id, active.id]);
    let checkpoint = (await roadmap.detail(1)).checkpoints[0];
    assert.equal(checkpoint.progress.percentage, 33);
    assert.equal(checkpoint.completed, false);
    assert.equal((await roadmap.detail(2)).status, 'locked');
    await tasks.change(p1.id, 'shared', 'complete', 12);
    let read = await goals.list({});
    assert.equal(read.find((g) => g.id === a.id).progress.percentage, 50);
    assert.equal(read.find((g) => g.id === b.id).progress.percentage, 100);
    assert.equal(read.find((g) => g.id === b.id).status, 'active');
    assert.equal((await roadmap.detail(1)).checkpoints[0].progress.percentage, 50);
    await tasks.change(p2.id, 'shared', 'complete', 8);
    assert.equal((await goals.list({})).find((g) => g.id === a.id).progress.percentage, 100);
    assert.equal((await goals.list({})).find((g) => g.id === a.id).status, 'active');
    assert.equal((await roadmap.detail(1)).checkpoints[0].completed, false);
    assert.equal((await roadmap.detail(2)).status, 'locked');
    const fractional = await goals.create({
      title: 'Fractional goal',
      type: 'research',
      linkedTaskIds: [s1, s2, opt],
    });
    assert.equal(fractional.progress.percentage, 67);
    await roadmap.linkGoals(1, 'chapter-1-review', [fractional.id, manual.id]);
    assert.equal(
      (await roadmap.detail(1)).checkpoints[0].progress.percentage,
      83,
      'Round only the final mean, not the individual displayed percentages',
    );
    await roadmap.linkGoals(1, 'chapter-1-review', [a.id, manual.id, active.id]);
    await goals.transition(a.id, 'complete');
    await roadmap.checkpoint(1, 'chapter-1-review', { completed: true });
    await tasks.change(p1.id, 'shared', 'reopen');
    read = await goals.list({});
    assert.equal(read.find((g) => g.id === a.id).progress.percentage, 50);
    assert.equal(read.find((g) => g.id === a.id).status, 'completed');
    assert.equal(read.find((g) => g.id === b.id).progress.percentage, 0);
    checkpoint = (await roadmap.detail(1)).checkpoints[0];
    assert.equal(checkpoint.progress.percentage, 50);
    assert.equal(checkpoint.completed, true);
    assert.equal((await roadmap.detail(2)).status, 'locked');
    const before = await gam.summary();
    await goals.transition(manual.id, 'archive');
    await goals.transition(active.id, 'archive');
    await goals.edit(a.id, { linkedTaskIds: [s1] });
    assert.equal((await goals.list({})).find((g) => g.id === a.id).status, 'completed');
    assert.equal((await roadmap.detail(1)).checkpoints[0].progress.percentage, 33);
    let after = await gam.summary();
    assert.equal(after.totalXp, before.totalXp);
    assert.deepEqual(after.todayActivity, before.todayActivity);
    assert.equal(after.currentStreak, before.currentStreak);
    await goals.edit(a.id, { linkedTaskIds: [s1, s2] });
    await goals.transition(a.id, 'archive');
    assert.equal((await roadmap.detail(1)).checkpoints[0].progress.percentage, 50);
    await tasks.change(p1.id, 'shared', 'complete');
    assert.equal((await gam.summary()).totalXp, 30);
    assert.equal((await goals.list({})).find((g) => g.id === a.id).progress.percentage, 100);
    const optional = await goals.create({
      title: 'Optional contribution',
      type: 'weekly',
      linkedTaskIds: [opt],
    });
    await tasks.change(p1.id, 'optional', 'complete');
    assert.equal((await goals.list({})).find((g) => g.id === optional.id).progress.percentage, 100);
    assert.equal((await goals.list({})).find((g) => g.id === optional.id).status, 'active');
    assert.equal((await gam.summary()).totalXp, 30);
    const linked = await backup.export();
    assert.equal(linked.schemaVersion, 1);
    assert.deepEqual(linked.data.goals.find((g) => g.id === a.id).linkedTaskIds, [s1, s2]);
    assert.deepEqual(
      linked.data.roadmapLevels.find((level) => level.levelNumber === 1).checkpoints[0].goalIds,
      [a.id, manual.id, active.id],
    );
    assert.equal(
      Object.hasOwn(
        linked.data.goals.find((g) => g.id === a.id),
        'progress',
      ),
      false,
    );
    for (const mutate of [
      (f) => (f.data.goals.find((g) => g.id === a.id).linkedTaskIds = ['2026-11-15:missing']),
      (f) => (f.data.goals.find((g) => g.id === a.id).linkedTaskIds = [s1, s1]),
      (f) =>
        (f.data.roadmapLevels.find((level) => level.levelNumber === 1).checkpoints[0].goalIds = [
          '0'.repeat(24),
        ]),
      (f) =>
        (f.data.roadmapLevels.find((level) => level.levelNumber === 1).checkpoints[0].goalIds = [
          a.id,
          a.id,
        ]),
    ]) {
      const bad = structuredClone(linked);
      mutate(bad);
      await assert.rejects(backup.preview(bad), (e) => e.getStatus() === 400);
    }
    target = await createOwned(uris[1]);
    const targetBackup = target.get(Backup);
    let preview = await targetBackup.preview(old);
    await targetBackup.restore({
      backup: old,
      digest: preview.digest,
      revision: preview.revision,
      confirmation: 'REPLACE ALL DATA',
    });
    assert.deepEqual((await targetBackup.export()).data, old.data);
    assert.equal((await target.get(Goal).list({}))[0].progress.mode, 'manual');
    preview = await targetBackup.preview(linked);
    await targetBackup.restore({
      backup: linked,
      digest: preview.digest,
      revision: preview.revision,
      confirmation: 'REPLACE ALL DATA',
    });
    assert.deepEqual((await targetBackup.export()).data, linked.data);
    assert.equal((await target.get(Roadmap).detail(1)).checkpoints[0].progress.percentage, 67);
    const file = require('../../docs/contracts/roadmap.v1.example.json');
    let importPreview = await importer.preview(file);
    await roadmap.linkGoals(1, 'chapter-1-review', [b.id]);
    await assert.rejects(
      importer.confirm({ roadmap: file, ...importPreview, confirmation: 'REPLACE ROADMAP' }),
      (e) => e.getStatus() === 409,
    );
    importPreview = await importer.preview(file);
    const nonRoadmap = (await backup.export()).data;
    await importer.confirm({ roadmap: file, ...importPreview, confirmation: 'REPLACE ROADMAP' });
    const replaced = await backup.export();
    for (const section of [
      'weeklyPlans',
      'xpTransactions',
      'dailyActivity',
      'goals',
      'achievements',
    ])
      assert.deepEqual(replaced.data[section], nonRoadmap[section]);
    assert.ok(
      (await roadmap.list()).every((level) =>
        level.checkpoints.every((c) => c.goalIds.length === 0 && c.progress.mode === 'manual'),
      ),
    );
    assert.equal((await goals.list({})).find((g) => g.id === a.id).linkedTaskIds.length, 2);
    console.log(
      'PASS connected progress: composite cross-week task IDs, shared/optional tasks, up/down progress, final-only rounding, independent manual state, archived contributions, strict link validation, unchanged XP/streak semantics, old/new v1 backups, and safe import link cleanup.',
    );
  } finally {
    if (source) await source.close();
    if (target) await target.close();
    for (let i = 0; i < names.length; i++) {
      assert.match(names[i], /^phd_quest_links_validation_[a-f0-9]{32}$/);
      await releaseDatabase(uris[i]);
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

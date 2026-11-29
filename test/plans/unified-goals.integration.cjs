const { legacyHarness, ownedFetch, portableData } = require('../research-isolation/legacy.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const fixture = require('./unified-goals.fixture.cjs');
test('unified goal migration, scopes, explicit promotion and transactional planning in one owned database', async (t) => {
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = '/phd_quest_stage4_' + randomUUID().replaceAll('-', '');
  const own = await legacyHarness();
  const call = async (endpoint, method = 'GET', body, status = 200, version) => {
    const response = await ownedFetch(own.base + endpoint, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(version ? { 'if-match': JSON.stringify(version) } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json();
    assert.equal(response.status, status, JSON.stringify(value));
    return value;
  };
  const preview = (command, status = 200) =>
    call('/weekly-plans/planning/preview', 'POST', { requestId: randomUUID(), ...command }, status);
  const confirm = (p, status = 201) =>
    call(
      '/weekly-plans/planning/confirm',
      'POST',
      { command: p.command, revision: p.revision, digest: p.digest },
      status,
    );
  const run = async (command) => {
    const p = await preview(command);
    assert.equal(p.canConfirm, true, JSON.stringify(p.issues));
    return confirm(p);
  };
  const allGoals = () => call('/goals');
  const getGoal = async (id) => (await allGoals()).find((goal) => goal.id === id);
  const getPlan = (id) => call('/weekly-plans/' + id);
  const source = async (plan) => {
    const value = await getPlan(plan.id);
    return { planId: value.id, editVersion: value.editVersion };
  };
  const addTask = async (date, id = 'task-' + randomUUID().slice(0, 8), extra = {}) => {
    const result = await run({
      kind: 'create-task',
      date,
      task: { id, title: 'Scheduled ' + id, estimatedMinutes: 30, xpReward: 8, ...extra },
    });
    return result.plans.find((plan) => plan.tasks.some((task) => task.id === id));
  };
  const raw = (record) => {
    const { id, ...fields } = record;
    return {
      ...fields,
      ...(fields.objectiveDetails
        ? {
            objectiveDetails: fields.objectiveDetails.map((objective) => ({
              ...objective,
              validatedAt: objective.validatedAt ? new Date(objective.validatedAt) : null,
              firstValidatedAt: objective.firstValidatedAt
                ? new Date(objective.firstValidatedAt)
                : null,
            })),
          }
        : {}),
      _id: new Types.ObjectId(id),
      createdAt: new Date(record.createdAt),
      updatedAt: new Date(record.updatedAt),
    };
  };
  try {
    const first = fixture.plan(),
      second = fixture.plan('222222222222222222222222', '2026-11-08');
    second.objectiveDetails[0].validatedAt = null;
    const broader = fixture.goal({ linkedTaskIds: [first.weekId + ':explicit-task'] });
    first.objectiveDetails[0].goalId = broader.id;
    await own.connection.collection('weekly_plans').insertMany([raw(first), raw(second)]);
    await own.connection
      .collection('goals')
      .insertOne({ ...raw(broader), completedAt: null, firstCompletedAt: null });
    const category = await call(
      '/research-skills/categories',
      'POST',
      { name: 'Unified goal migration' },
      201,
    );
    const skill = await call(
      '/research-skills',
      'POST',
      {
        name: 'Stable existing goal reference',
        categoryId: category.id,
        associations: [{ sourceType: 'research_goal', sourceId: broader.id, targetLevel: 2 }],
      },
      201,
    );
    let migration, legacyBackup;
    await t.test(
      'read-only migration inventory preserves explicit identity and refuses stale execution',
      async () => {
        const revision = (
          await own.connection.collection('_application_control').findOne({ _id: 'writes' })
        ).revision;
        legacyBackup ??= await call('/backup/export');
        migration = await call('/goals/migration/preview');
        assert.equal(migration.report.objectives, 2);
        assert.equal(migration.report.created, 2);
        assert.equal(migration.report.validated, 1);
        assert.equal(migration.report.taskAssociations, 2);
        assert.deepEqual(migration.report.conflicts, []);
        assert.equal(
          (await own.connection.collection('_application_control').findOne({ _id: 'writes' }))
            .revision,
          revision,
        );
        await call(
          '/goals',
          'POST',
          { title: 'Intervening independent goal', type: 'research' },
          201,
        );
        await call(
          '/goals/migration/confirm',
          'POST',
          { revision: migration.revision, digest: migration.digest },
          409,
        );
        assert.equal(await own.connection.collection('goals').countDocuments(), 2);
      },
    );
    await t.test(
      'migration rollback and replay preserve source records, validation and external references without rewards',
      async () => {
        const {
          GoalMigrationService,
        } = require('../../dist-auth/modules/goals/business/services/goal-migration.service');
        const {
          GoalMigrationRepository,
        } = require('../../dist-auth/modules/goals/persistence/repositories/goal-migration.repository');
        const service = own.app.get(GoalMigrationService),
          repository = own.app.get(GoalMigrationRepository),
          originalApply = repository.apply;
        const beforePlans = await own.connection
          .collection('weekly_plans')
          .find()
          .sort({ _id: 1 })
          .toArray();
        const beforeGoals = await own.connection
          .collection('goals')
          .find()
          .sort({ _id: 1 })
          .toArray();
        const untouched = async () =>
          Promise.all(
            [
              'xp_transactions',
              'daily_activity',
              'achievements',
              'research_skills',
              'roadmap_levels',
              'supervisor_meetings',
              'focus_sessions',
            ].map(async (name) => [
              name,
              await own.connection.collection(name).find().sort({ _id: 1 }).toArray(),
            ]),
          );
        const before = await untouched();
        repository.apply = async (...args) => {
          await originalApply.apply(repository, args);
          throw Error('Injected migration failure');
        };
        migration = await service.preview();
        await assert.rejects(() => service.confirm(migration), /Injected migration failure/);
        repository.apply = originalApply;
        assert.deepEqual(
          await own.connection.collection('weekly_plans').find().sort({ _id: 1 }).toArray(),
          beforePlans,
        );
        assert.deepEqual(
          await own.connection.collection('goals').find().sort({ _id: 1 }).toArray(),
          beforeGoals,
        );
        migration = await call('/goals/migration/preview');
        await call(
          '/goals/migration/confirm',
          'POST',
          { revision: migration.revision, digest: migration.digest },
          201,
        );
        const goals = await allGoals();
        const migrated = goals.find(
          (goal) => goal.scope === 'weekly' && goal.weekId === first.weekId,
        );
        assert.equal(migrated.completedAt, first.objectiveDetails[0].validatedAt);
        assert.equal(migrated.firstCompletedAt, first.objectiveDetails[0].firstValidatedAt);
        assert.equal(migrated.description, first.objectiveDetails[0].description);
        assert.equal(migrated.deliverable, first.objectiveDetails[0].deliverable);
        assert.deepEqual(migrated.linkedTaskIds, [first.weekId + ':explicit-task']);
        assert.equal(migrated.progress.percentage, 0);
        assert.deepEqual((await getPlan(first.id)).objectiveDetails, first.objectiveDetails);
        assert.equal((await getGoal(broader.id)).scope, 'research');
        assert.equal(
          (await call('/research-skills/' + skill.id)).associations[0].sourceId,
          broader.id,
        );
        assert.deepEqual(await untouched(), before);
        const records = await own.connection.collection('goals').find().sort({ _id: 1 }).toArray();
        const again = await call('/goals/migration/preview');
        assert.equal(again.report.created, 0);
        assert.equal(again.report.changedPlans, 0);
        await call(
          '/goals/migration/confirm',
          'POST',
          { revision: again.revision, digest: again.digest },
          201,
        );
        assert.deepEqual(
          await own.connection.collection('goals').find().sort({ _id: 1 }).toArray(),
          records,
        );
      },
    );
    await t.test(
      'scoped goals exist before plans; canonical week and actual month dates are enforced on direct APIs',
      async () => {
        const count = await own.connection.collection('weekly_plans').countDocuments();
        const standalone = await call(
          '/goals',
          'POST',
          { title: 'Outcome before scheduling', scope: 'weekly', weekId: '2027-01-03' },
          201,
        );
        assert.equal(await own.connection.collection('weekly_plans').countDocuments(), count);
        assert.equal(standalone.weekId, '2027-01-03');
        await call('/goals', 'POST', { title: 'Missing week', scope: 'weekly' }, 400);
        await call(
          '/goals',
          'POST',
          { title: 'Invalid month', scope: 'monthly', month: '2027-13' },
          400,
        );
        const feb = await addTask('2027-02-28', 'february-task'),
          mar = await addTask('2027-03-01', 'march-task');
        assert.equal(feb.weekId, mar.weekId);
        const monthly = await call(
          '/goals',
          'POST',
          {
            title: 'February research',
            scope: 'monthly',
            month: '2027-02',
            linkedTaskIds: [feb.weekId + ':february-task'],
          },
          201,
        );
        await call(
          '/goals/' + monthly.id,
          'PATCH',
          { linkedTaskIds: [feb.weekId + ':february-task', mar.weekId + ':march-task'] },
          409,
        );
        await call(
          '/goals',
          'POST',
          {
            title: 'Unrestricted legacy weekly label',
            type: 'weekly',
            linkedTaskIds: [feb.weekId + ':february-task', mar.weekId + ':march-task'],
          },
          201,
        );
        await call(
          '/goals/' + standalone.id,
          'PATCH',
          { scope: 'research', weekId: null, month: null },
          409,
        );
        await call('/goals/' + standalone.id, 'PATCH', {
          scope: 'research',
          weekId: null,
          month: null,
          promotionConfirmed: true,
        });
      },
    );
    let movedGoal;
    await t.test(
      'rescheduling proposes explicit promotion and atomically preserves stable goal/task/skill/meeting references',
      async () => {
        let plan = await addTask('2026-11-27', 'moving-scope');
        const ref = plan.weekId + ':moving-scope';
        const goal = await call(
          '/goals',
          'POST',
          {
            title: 'Weekly outcome to promote',
            scope: 'weekly',
            weekId: '2026-11-22',
            linkedTaskIds: [ref],
          },
          201,
        );
        await call('/goals/' + goal.id + '/complete', 'PATCH', {});
        const validated = await getGoal(goal.id);
        const supervisor = await call('/supervisors', 'POST', { name: 'Scope supervisor' }, 201);
        let meeting = await call(
          '/supervisor-meetings',
          'POST',
          {
            title: 'Preserved reference',
            goalIds: [goal.id],
            scheduledAt: '2026-12-01T10:00:00Z',
            supervisorIds: [supervisor.id],
          },
          201,
        );
        await call(
          '/supervisor-meetings/' + meeting.id + '/actions',
          'POST',
          {
            title: 'Follow this task',
            phase: 'pre_meeting',
            linkedTaskIds: [ref],
          },
          201,
          meeting.editVersion,
        );
        const version = await source(plan);
        const command = {
          kind: 'move-task',
          ...version,
          taskId: 'moving-scope',
          date: '2026-11-29',
        };
        const blocked = await preview(command);
        assert.equal(blocked.canConfirm, false);
        const issue = blocked.issues.find((issue) => issue.goalId === goal.id);
        assert.deepEqual(issue.promotions, [
          { scope: 'monthly', month: '2026-11' },
          { scope: 'research' },
        ]);
        await confirm(blocked, 409);
        assert.deepEqual((await getGoal(goal.id)).linkedTaskIds, [ref]);
        const promoted = await run({
          ...command,
          goalResolutions: [
            { goalId: goal.id, action: 'promote', scope: 'monthly', month: '2026-11' },
          ],
        });
        plan = promoted.plans.find((plan) => plan.tasks.some((task) => task.id === 'moving-scope'));
        const next = await getGoal(goal.id);
        assert.equal(next.id, goal.id);
        assert.equal(next.scope, 'monthly');
        assert.equal(next.completedAt, validated.completedAt);
        assert.equal(next.firstCompletedAt, validated.firstCompletedAt);
        assert.deepEqual(next.linkedTaskIds, [plan.weekId + ':moving-scope']);
        meeting = await call('/supervisor-meetings/' + meeting.id);
        assert.deepEqual(meeting.actions[0].linkedTaskIds, next.linkedTaskIds);
        const december = await preview({
          kind: 'move-task',
          ...(await source(plan)),
          taskId: 'moving-scope',
          date: '2026-12-01',
        });
        assert.deepEqual(december.issues.find((issue) => issue.goalId === goal.id).promotions, [
          { scope: 'research' },
        ]);
        await run({
          ...december.command,
          goalResolutions: [{ goalId: goal.id, action: 'promote', scope: 'research' }],
        });
        movedGoal = await getGoal(goal.id);
        assert.equal(movedGoal.scope, 'research');
        assert.equal(movedGoal.completedAt, validated.completedAt);
      },
    );
    await t.test(
      'same-week monthly boundary rescheduling supports explicit unlink without losing the goal',
      async () => {
        const plan = await addTask('2026-11-30', 'monthly-unlink');
        const goal = await call(
          '/goals',
          'POST',
          {
            title: 'November only',
            scope: 'monthly',
            month: '2026-11',
            linkedTaskIds: [plan.weekId + ':monthly-unlink'],
          },
          201,
        );
        const command = {
          kind: 'move-task',
          ...(await source(plan)),
          taskId: 'monthly-unlink',
          date: '2026-12-02',
        };
        assert.equal((await preview(command)).canConfirm, false);
        await run({ ...command, goalResolutions: [{ goalId: goal.id, action: 'unlink' }] });
        const after = await getGoal(goal.id);
        assert.equal(after.scope, 'monthly');
        assert.deepEqual(after.linkedTaskIds, []);
        assert.equal(
          (await getPlan(plan.id)).tasks.find((task) => task.id === 'monthly-unlink').date,
          '2026-12-02',
        );
      },
    );
    await t.test(
      'manual plan goals and tasks save atomically with explicit multi-goal contributions and workload guards',
      async () => {
        const draftId = 'g-' + randomUUID().replaceAll('-', '');
        const command = {
          kind: 'create-plan',
          date: '2027-04-06',
          plan: {
            title: 'Unified manual plan',
            capacityMinutes: 60,
            goals: [{ draftId, title: 'Initial Weekly Goal', scope: 'weekly' }],
            tasks: [
              {
                id: 'initial-selected',
                date: '2027-04-06',
                title: 'Selected task',
                estimatedMinutes: 30,
                xpReward: 17,
                goalIds: [draftId],
              },
              {
                id: 'initial-unselected',
                date: '2027-04-06',
                title: 'Unselected task',
                estimatedMinutes: 30,
                xpReward: 8,
              },
            ],
          },
        };
        const xp = (await call('/gamification/summary')).totalXp;
        const saved = await run(command);
        const plan = saved.plans[0],
          goal = (await allGoals()).find((goal) => goal.title === 'Initial Weekly Goal');
        assert.equal(goal.weekId, plan.weekId);
        assert.deepEqual(goal.linkedTaskIds, [plan.weekId + ':initial-selected']);
        assert.deepEqual(plan.objectives, []);
        assert.equal(plan.workload.plannedMinutes, 60);
        assert.equal((await call('/gamification/summary')).totalXp, xp);
        const overload = await preview({
          kind: 'create-task',
          date: '2027-04-06',
          task: { title: 'Over budget', estimatedMinutes: 30, xpReward: 5 },
        });
        assert.equal(overload.canConfirm, false);
        await confirm(overload, 409);
        assert.equal((await getPlan(plan.id)).tasks.length, 2);
        const goalCount = (await allGoals()).length;
        await preview(
          {
            ...command,
            date: '2027-05-04',
            plan: {
              ...command.plan,
              goals: [{ ...command.plan.goals[0], targetDate: '2027-02-30' }],
              tasks: [],
            },
          },
          400,
        );
        assert.equal((await allGoals()).length, goalCount);
        await preview(
          {
            kind: 'upsert-objective',
            ...(await source(plan)),
            objective: { title: 'Retired domain' },
          },
          409,
        );
      },
    );
    await t.test(
      'goal editing, task linking, duplication, imports and concurrency cannot bypass final period checks',
      async () => {
        const plan = await addTask('2027-06-08', 'period-link'),
          goal = await call(
            '/goals',
            'POST',
            { title: 'Another period', scope: 'weekly', weekId: '2027-06-13' },
            201,
          );
        const blocked = await preview({
          kind: 'edit-task',
          ...(await source(plan)),
          taskId: 'period-link',
          task: { goalIds: [goal.id] },
        });
        assert.equal(blocked.canConfirm, false);
        await confirm(blocked, 409);
        const duplicate = await preview({
          kind: 'duplicate-task',
          ...(await source(plan)),
          taskId: 'period-link',
          date: '2027-06-09',
          task: { goalIds: [goal.id] },
        });
        assert.equal(duplicate.canConfirm, false);
        const native = await preview({
          kind: 'edit-goal',
          goalId: movedGoal.id,
          goalVersion: movedGoal.editVersion,
          goal: {
            title: movedGoal.title,
            scope: 'weekly',
            weekId: '2026-11-22',
            month: null,
            linkedTaskIds: movedGoal.linkedTaskIds,
          },
        });
        assert.equal(native.canConfirm, false);
        const a = await preview({
            kind: 'create-task',
            date: '2027-07-06',
            task: { title: 'Concurrent A', estimatedMinutes: 30 },
          }),
          b = await preview({
            kind: 'create-task',
            date: '2027-07-06',
            task: { title: 'Concurrent B', estimatedMinutes: 30 },
          });
        const results = await Promise.all(
          [a, b].map((p) =>
            ownedFetch(own.base + '/weekly-plans/planning/confirm', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ command: p.command, revision: p.revision, digest: p.digest }),
            }).then((response) => response.status),
          ),
        );
        assert.deepEqual(results.sort(), [201, 409]);
      },
    );
    await t.test(
      'old/new v1 backups preserve scopes, mappings and historical ISO validation through atomic restore',
      async () => {
        const exported = await call('/backup/export');
        const p = await call('/backup/preview', 'POST', { backup: exported }, 201);
        assert.equal(p.goalMigration.created, 0);
        const restored = await call(
          '/backup/import',
          'POST',
          {
            backup: exported,
            digest: p.digest,
            revision: p.revision,
            confirmation: 'REPLACE ALL DATA',
          },
          201,
        );
        assert.equal(restored.restored, true);
        const after = await call('/backup/export');
        assert.deepEqual(portableData(after.data).goals, portableData(exported.data).goals);
        assert.deepEqual(
          portableData(after.data).weeklyPlans,
          portableData(exported.data).weeklyPlans,
        );
        const old = legacyBackup;
        const legacy = await call('/backup/preview', 'POST', { backup: old }, 201);
        assert.equal(legacy.goalMigration.created, 2);
        await call(
          '/backup/import',
          'POST',
          {
            backup: old,
            digest: legacy.digest,
            revision: legacy.revision,
            confirmation: 'REPLACE ALL DATA',
          },
          201,
        );
        const once = portableData((await call('/backup/export')).data);
        const repeat = await call('/backup/preview', 'POST', { backup: old }, 201);
        await call(
          '/backup/import',
          'POST',
          {
            backup: old,
            digest: repeat.digest,
            revision: repeat.revision,
            confirmation: 'REPLACE ALL DATA',
          },
          201,
        );
        assert.deepEqual(portableData((await call('/backup/export')).data), once);
      },
    );
    await t.test(
      'legacy JSON imports map objectives to Weekly Goals and repeat without creating duplicates',
      async () => {
        const period = await call('/weekly-plans/planning/context?date=2028-01-04');
        const file = {
          schemaVersion: 1,
          weekId: period.weekId,
          startDate: period.startDate,
          endDate: period.endDate,
          title: 'Legacy weekly JSON',
          objectives: ['Imported outcome'],
          tasks: [
            {
              id: 'imported',
              date: '2028-01-04',
              title: 'Imported task',
              estimatedMinutes: 30,
              xpReward: 8,
              priority: 'medium',
              isOptional: false,
              deliverable: 'Notes',
            },
          ],
        };
        await run({ kind: 'import', importedPlan: file });
        const before = (await allGoals()).filter(
          (goal) => goal.scope === 'weekly' && goal.weekId === period.weekId,
        );
        assert.equal(before.length, 1);
        await run({ kind: 'import', importedPlan: file });
        assert.equal(
          (await allGoals()).filter(
            (goal) => goal.scope === 'weekly' && goal.weekId === period.weekId,
          ).length,
          1,
        );
      },
    );
  } finally {
    await own.cleanup();
  }
});

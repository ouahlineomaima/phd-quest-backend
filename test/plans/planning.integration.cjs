const { legacyHarness, ownedFetch, portableData } = require('../research-isolation/legacy.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');

test('manual weekly planning, atomic workload and reference integrity in an owned database', async (t) => {
  const uri = new URL(process.env.MONGODB_URI);
  uri.pathname = '/phd_quest_stage4_' + randomUUID().replaceAll('-', '');
  const own = await legacyHarness();
  const call = async (endpoint, method = 'GET', body, expected = 200, version) => {
    const response = await ownedFetch(own.base + endpoint, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(version ? { 'if-match': JSON.stringify(version) } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
  const fresh = (plan) => call('/weekly-plans/' + plan.id);
  const preview = (command, expected = 200) =>
    call(
      '/weekly-plans/planning/preview',
      'POST',
      { requestId: randomUUID(), ...command },
      expected,
    );
  const commit = (p, expected = 201) =>
    call(
      '/weekly-plans/planning/confirm',
      'POST',
      { command: p.command, revision: p.revision, digest: p.digest },
      expected,
    );
  const execute = async (command) => {
    const p = await preview(command);
    assert.equal(p.canConfirm, true, JSON.stringify(p.issues));
    return commit(p);
  };
  const createPlan = async (date, capacityMinutes = 360, extra = {}) =>
    (
      await execute({
        kind: 'create-plan',
        date,
        plan: { title: 'Planning test ' + date, capacityMinutes, ...extra },
      })
    ).plans[0];
  const addTask = async (date, minutes = 30, extra = {}) =>
    (
      await execute({
        kind: 'create-task',
        date,
        task: { title: 'Task ' + date, estimatedMinutes: minutes, xpReward: 7, ...extra },
      })
    ).plans.find((plan) => plan.tasks.some((task) => task.date === date));
  const source = async (plan) => {
    const value = await fresh(plan);
    return { planId: value.id, editVersion: value.editVersion };
  };
  try {
    await t.test(
      'date-only Sunday/Saturday periods, boundary dates and read-only context',
      async () => {
        const before = await own.connection
          .collection('_application_control')
          .findOne({ _id: 'writes' });
        for (const [date, start, end] of [
          ['2027-01-01', '2026-12-27', '2027-01-02'],
          ['2028-02-29', '2028-02-27', '2028-03-04'],
          ['2026-11-28', '2026-11-22', '2026-11-28'],
        ]) {
          const context = await call('/weekly-plans/planning/context?date=' + date);
          assert.equal(context.weekId, start);
          assert.equal(context.endDate, end);
          assert.equal(context.plan, null);
        }
        await call('/weekly-plans/planning/context?date=2027-02-30', 'GET', undefined, 400);
        assert.deepEqual(
          await own.connection.collection('_application_control').findOne({ _id: 'writes' }),
          before,
        );
      },
    );
    let empty, full, withGoals;
    await t.test(
      'empty plans, metadata edits, unique weeks and stale plan protection',
      async () => {
        empty = await createPlan('2027-01-05', 0);
        assert.deepEqual(empty.tasks, []);
        assert.deepEqual(empty.objectives, []);
        await preview({ kind: 'create-plan', date: '2027-01-07' }, 409);
        const result = await execute({
          kind: 'edit-plan',
          ...(await source(empty)),
          plan: {
            title: 'Renamed empty plan',
            phase: 'Preparation',
            theme: 'Reading',
            capacityMinutes: 60,
          },
        });
        assert.equal(result.plans[0].title, 'Renamed empty plan');
        assert.equal(result.plans[0].capacityMinutes, 60);
        await preview(
          {
            kind: 'edit-plan',
            planId: empty.id,
            editVersion: empty.editVersion,
            plan: { title: 'Stale title' },
          },
          409,
        );
      },
    );
    await t.test(
      'task creation auto-creates a week atomically and preserves custom XP',
      async () => {
        const beforeXp = (await call('/gamification/summary')).totalXp;
        await preview(
          {
            kind: 'create-task',
            date: '2027-02-03',
            task: { title: 'Invalid', estimatedMinutes: 0 },
          },
          400,
        );
        assert.equal((await call('/weekly-plans/planning/context?date=2027-02-03')).plan, null);
        const result = await addTask('2027-02-03', 45);
        assert.equal(result.capacityMinutes, 360);
        assert.equal(result.tasks[0].xpReward, 7);
        assert.equal(result.tasks[0].status, 'pending');
        assert.equal(result.tasks[0].actualMinutes, 0);
        assert.equal((await call('/gamification/summary')).totalXp, beforeXp);
        const p = await preview({
          kind: 'create-task',
          date: '2027-03-03',
          task: { title: 'Too large', estimatedMinutes: 400 },
        });
        assert.equal(p.canConfirm, false);
        await commit(p, 409);
        assert.equal((await call('/weekly-plans/planning/context?date=2027-03-03')).plan, null);
      },
    );
    await t.test(
      'exact capacity, combined adjustment, invalid reduction and all-or-nothing validation',
      async () => {
        full = await createPlan('2027-04-06');
        full = await addTask('2027-04-06', 300, { id: 'large' });
        full = await addTask('2027-04-07', 60, { id: 'adjustable' });
        const p = await preview({
          kind: 'create-task',
          date: '2027-04-08',
          task: { title: 'New allocation', estimatedMinutes: 30 },
        });
        assert.equal(p.canConfirm, false);
        assert.equal(p.issues[0].code, 'WORKLOAD_EXCEEDED');
        const saved = await fresh(full);
        const combined = await execute({
          kind: 'create-task',
          date: '2027-04-08',
          task: { title: 'New allocation', estimatedMinutes: 30 },
          workload: [
            {
              weekId: saved.weekId,
              editVersion: saved.editVersion,
              estimates: [{ taskId: 'adjustable', estimatedMinutes: 30 }],
            },
          ],
        });
        full = combined.plans[0];
        assert.equal(full.workload.plannedMinutes, 360);
        assert.equal(full.tasks.find((task) => task.id === 'adjustable').xpReward, 7);
        const reduction = await preview({
          kind: 'workload',
          ...(await source(full)),
          workload: [{ weekId: full.weekId, capacityMinutes: 300 }],
        });
        assert.equal(reduction.canConfirm, false);
        await commit(reduction, 409);
        assert.equal((await fresh(full)).capacityMinutes, 360);
        await preview(
          {
            kind: 'create-task',
            date: '2027-04-08',
            task: { title: 'Rollback', estimatedMinutes: 30 },
            workload: [
              {
                weekId: full.weekId,
                editVersion: full.editVersion,
                capacityMinutes: 500,
                estimates: [{ taskId: 'missing', estimatedMinutes: 1 }],
              },
            ],
          },
          400,
        );
        assert.equal((await fresh(full)).capacityMinutes, 360);
      },
    );
    await t.test(
      'concurrent previews cannot spend the same remaining capacity or duplicate a missing week',
      async () => {
        const date = '2027-05-04';
        await addTask(date, 330);
        const [a, b] = await Promise.all([
          preview({ kind: 'create-task', date, task: { title: 'A', estimatedMinutes: 30 } }),
          preview({ kind: 'create-task', date, task: { title: 'B', estimatedMinutes: 30 } }),
        ]);
        const responses = await Promise.all(
          [a, b].map((p) =>
            ownedFetch(own.base + '/weekly-plans/planning/confirm', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ command: p.command, revision: p.revision, digest: p.digest }),
            }),
          ),
        );
        assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
        const period = await call('/weekly-plans/planning/context?date=' + date);
        assert.equal(period.plan.workload.plannedMinutes, 360);
        const [c, d] = await Promise.all([
          preview({
            kind: 'create-task',
            date: '2027-06-01',
            task: { title: 'One', estimatedMinutes: 30 },
          }),
          preview({
            kind: 'create-task',
            date: '2027-06-01',
            task: { title: 'Two', estimatedMinutes: 30 },
          }),
        ]);
        await commit(c);
        await commit(d, 409);
        assert.equal(
          await own.connection
            .collection('weekly_plans')
            .countDocuments({ weekId: c.selectedWeekId }),
          1,
        );
      },
    );
    await t.test(
      'unified goals, selected contributions and independent manual validation are atomic',
      async () => {
        const draftId = 'g-' + randomUUID().replaceAll('-', '');
        withGoals = await createPlan('2027-07-06', 360, {
          goals: [{ draftId, title: 'Confirm research direction', scope: 'weekly' }],
          tasks: [
            { id: 'selected', title: 'Selected task', estimatedMinutes: 30, goalIds: [draftId] },
            { id: 'unselected', title: 'Unselected task', estimatedMinutes: 30 },
          ],
        });
        let goal = (await call('/goals')).find(
          (item) => item.title === 'Confirm research direction',
        );
        assert.deepEqual(goal.linkedTaskIds, [withGoals.weekId + ':selected']);
        assert.equal(goal.status, 'active');
        assert.deepEqual(withGoals.objectives, []);
        await execute({
          kind: 'goal-action',
          goalId: goal.id,
          goalVersion: goal.editVersion,
          goalAction: 'complete',
        });
        goal = (await call('/goals')).find((item) => item.id === goal.id);
        assert.equal(goal.status, 'completed');
        assert.equal(goal.progress.percentage, 0);
        await execute({
          kind: 'goal-action',
          goalId: goal.id,
          goalVersion: goal.editVersion,
          goalAction: 'reopen',
        });
        await execute({
          kind: 'edit-task',
          ...(await source(withGoals)),
          taskId: 'selected',
          task: { goalIds: [] },
        });
        assert.deepEqual(
          (await call('/goals')).find((item) => item.id === goal.id).linkedTaskIds,
          [],
        );
        await execute({
          kind: 'edit-task',
          ...(await source(withGoals)),
          taskId: 'selected',
          task: { goalIds: [goal.id] },
        });
        await preview(
          {
            kind: 'create-plan',
            date: '2027-08-03',
            plan: {
              goals: [{ title: 'Must roll back', scope: 'weekly', targetDate: '2027-02-30' }],
            },
          },
          400,
        );
        assert.equal((await call('/weekly-plans/planning/context?date=2027-08-03')).plan, null);
        assert.equal(
          (await call('/goals')).some((goal) => goal.title === 'Must roll back'),
          false,
        );
      },
    );
    await t.test(
      'completed estimates and rewards are protected; reopening cannot change awarded rewards',
      async () => {
        let plan = await addTask('2027-09-07', 30, { id: 'history-task', xpReward: 10 });
        await call('/weekly-plans/' + plan.id + '/tasks/history-task/complete', 'PATCH', {
          actualMinutes: 1000,
        });
        plan = await fresh(plan);
        await preview(
          {
            kind: 'edit-task',
            ...(await source(plan)),
            taskId: 'history-task',
            task: { estimatedMinutes: 20 },
          },
          409,
        );
        await preview(
          {
            kind: 'edit-task',
            ...(await source(plan)),
            taskId: 'history-task',
            task: { xpReward: 11 },
          },
          409,
        );
        await preview(
          {
            kind: 'workload',
            ...(await source(plan)),
            workload: [
              {
                weekId: plan.weekId,
                estimates: [{ taskId: 'history-task', estimatedMinutes: 20 }],
              },
            ],
          },
          409,
        );
        assert.equal(plan.workload.actualMinutes, 1000);
        await call('/weekly-plans/' + plan.id + '/tasks/history-task/reopen', 'PATCH', {});
        plan = await fresh(plan);
        await preview(
          {
            kind: 'edit-task',
            ...(await source(plan)),
            taskId: 'history-task',
            task: { xpReward: 99 },
          },
          409,
        );
        await preview(
          {
            kind: 'delete-task',
            ...(await source(plan)),
            taskId: 'history-task',
            confirmation: 'DELETE TASK',
          },
          409,
        );
        const xp = (await call('/gamification/summary')).totalXp;
        await call('/weekly-plans/' + plan.id + '/tasks/history-task/complete', 'PATCH', {});
        assert.equal((await call('/gamification/summary')).totalXp, xp);
      },
    );
    await t.test(
      'duplication resets identity/history and rescheduling migrates goal and skill references',
      async () => {
        let plan = await addTask('2027-10-05', 30, { id: 'moving-task' });
        const originalRef = plan.weekId + ':moving-task';
        const goal = await call(
          '/goals',
          'POST',
          { title: 'Move contribution', type: 'research', linkedTaskIds: [originalRef] },
          201,
        );
        const category = await call(
          '/research-skills/categories',
          'POST',
          { name: 'Planning links' },
          201,
        );
        const skill = await call(
          '/research-skills',
          'POST',
          {
            name: 'Stable references',
            categoryId: category.id,
            associations: [{ sourceType: 'weekly_task', sourceId: originalRef, targetLevel: 2 }],
          },
          201,
        );
        const supervisor = await call('/supervisors', 'POST', { name: 'Planning supervisor' }, 201);
        const meeting = await call(
          '/supervisor-meetings',
          'POST',
          {
            title: 'Planning references',
            scheduledAt: '2027-10-10T10:00:00Z',
            supervisorIds: [supervisor.id],
          },
          201,
        );
        await call(
          '/supervisor-meetings/' + meeting.id + '/actions',
          'POST',
          { title: 'Review this task', phase: 'pre_meeting', linkedTaskIds: [originalRef] },
          201,
          meeting.editVersion,
        );
        await preview(
          {
            kind: 'delete-task',
            ...(await source(plan)),
            taskId: 'moving-task',
            confirmation: 'DELETE TASK',
          },
          409,
        );
        const moved = await execute({
          kind: 'move-task',
          ...(await source(plan)),
          taskId: 'moving-task',
          date: '2027-10-12',
        });
        const destination = moved.plans.find((item) =>
          item.tasks.some((task) => task.id === 'moving-task'),
        );
        const newRef = destination.weekId + ':moving-task';
        assert.deepEqual((await call('/goals')).find((item) => item.id === goal.id).linkedTaskIds, [
          newRef,
        ]);
        assert.equal((await call('/research-skills/' + skill.id)).associations[0].sourceId, newRef);
        assert.deepEqual(
          (await call('/supervisor-meetings/' + meeting.id)).actions[0].linkedTaskIds,
          [newRef],
        );
        assert.equal((await fresh(plan)).tasks.length, 0);
        const duplicate = await execute({
          kind: 'duplicate-task',
          ...(await source(destination)),
          taskId: 'moving-task',
          date: '2027-10-13',
          task: { title: 'Fresh copy' },
        });
        const copy = duplicate.plans
          .find((item) => item.id === destination.id)
          .tasks.find((task) => task.title === 'Fresh copy');
        assert.notEqual(copy.id, 'moving-task');
        assert.equal(copy.actualMinutes, 0);
        assert.equal(copy.firstCompletedAt, null);
        assert.deepEqual((await call('/goals')).find((item) => item.id === goal.id).linkedTaskIds, [
          newRef,
        ]);
      },
    );
    await t.test(
      'active and historical Focus task references block rescheduling and deletion safely',
      async () => {
        const plan = await addTask('2028-02-01', 30, { id: 'focused' });
        const focus = await call(
          '/focus-sessions/start',
          'POST',
          {
            sessionId: randomUUID(),
            ownerId: randomUUID(),
            kind: 'focus',
            mode: 'stopwatch',
            targetSeconds: null,
            taskRef: plan.weekId + ':focused',
          },
          201,
        );
        await preview(
          {
            kind: 'move-task',
            ...(await source(plan)),
            taskId: 'focused',
            date: '2028-02-08',
          },
          409,
        );
        await call(
          '/focus-sessions/' + focus.sessionId + '/stop',
          'POST',
          {},
          201,
          focus.editVersion,
        );
        await preview(
          {
            kind: 'delete-task',
            ...(await source(plan)),
            taskId: 'focused',
            confirmation: 'DELETE TASK',
          },
          409,
        );
      },
    );
    await t.test('safe eligible deletion and legacy overload access/correction', async () => {
      const plan = await addTask('2027-11-02', 30, { id: 'delete-me' });
      await execute({
        kind: 'delete-task',
        ...(await source(plan)),
        taskId: 'delete-me',
        confirmation: 'DELETE TASK',
      });
      const updated = await fresh(plan);
      assert.equal(updated.workload.plannedMinutes, 0);
      await execute({
        kind: 'delete-plan',
        ...(await source(updated)),
        confirmation: 'DELETE PLAN',
      });
      await call('/weekly-plans/' + updated.id, 'GET', undefined, 404);
      const record = {
        _id: new Types.ObjectId(),
        schemaVersion: 1,
        weekId: '2027-12-05',
        startDate: '2027-12-05',
        endDate: '2027-12-11',
        title: 'Legacy overloaded',
        objectives: [],
        tasks: [
          {
            id: 'legacy',
            date: '2027-12-06',
            title: 'Legacy task',
            estimatedMinutes: 500,
            xpReward: 5,
            priority: 'medium',
            isOptional: false,
            deliverable: 'Notes',
            status: 'pending',
            actualMinutes: 0,
            completedAt: null,
            firstCompletedAt: null,
          },
        ],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      await own.connection.collection('weekly_plans').insertOne(record);
      const legacy = await call('/weekly-plans/' + record._id);
      assert.equal(legacy.workload.overallocated, true);
      assert.equal(legacy.workload.legacyCapacity, true);
      const reduced = await execute({
        kind: 'workload',
        ...(await source(legacy)),
        workload: [
          { weekId: legacy.weekId, estimates: [{ taskId: 'legacy', estimatedMinutes: 450 }] },
        ],
      });
      assert.equal(reduced.plans[0].workload.plannedMinutes, 450);
      const corrected = await execute({
        kind: 'workload',
        ...(await source(legacy)),
        workload: [{ weekId: legacy.weekId, capacityMinutes: 450 }],
      });
      assert.equal(corrected.plans[0].workload.overallocated, false);
    });
    await t.test(
      'import merge is idempotent, preserves manual records and requires protected/ambiguous resolutions',
      async () => {
        await createPlan('2028-01-04', 360, {
          goals: [{ title: 'Manual goal', scope: 'weekly' }],
        });
        let plan = await addTask('2028-01-04', 30, { id: 'manual' });
        const example = require('../../docs/contracts/weekly-plan.v1.example.json');
        const imported = {
          ...structuredClone(example),
          weekId: plan.weekId,
          startDate: plan.startDate,
          endDate: plan.endDate,
          objectives: ['Imported objective'],
          tasks: [
            { ...example.tasks[0], id: 'imported', date: plan.startDate, estimatedMinutes: 30 },
          ],
        };
        const ambiguous = await preview({ kind: 'import', importedPlan: imported });
        assert.equal(ambiguous.canConfirm, false);
        const command = {
          kind: 'import',
          importedPlan: imported,
          resolutions: [{ id: 'objective:0', action: 'new' }],
        };
        const merged = await execute(command);
        plan = merged.plans[0];
        assert.deepEqual(plan.tasks.map((task) => task.id).sort(), ['imported', 'manual']);
        const repeat = await execute({ kind: 'import', importedPlan: imported });
        assert.equal(repeat.plans[0].tasks.length, 2);
        assert.equal(repeat.plans[0].objectives.length, 1);
        assert.equal(
          (await call('/goals')).filter(
            (goal) => goal.scope === 'weekly' && goal.weekId === plan.weekId,
          ).length,
          2,
        );
        await call('/weekly-plans/' + plan.id + '/tasks/imported/complete', 'PATCH', {});
        imported.tasks[0].xpReward++;
        const protectedPreview = await preview({ kind: 'import', importedPlan: imported });
        assert.ok(protectedPreview.issues.some((issue) => issue.code === 'PROTECTED_TASK'));
        await execute({
          kind: 'import',
          importedPlan: imported,
          resolutions: [{ id: 'task:imported', action: 'preserve' }],
        });
      },
    );
    await t.test(
      'new backup round trip, old v1 optional fields and dangling objective references',
      async () => {
        const {
          BackupService,
        } = require('../../dist-auth/modules/backup/business/services/backup.service');
        const goal = (await call('/goals')).find(
          (item) => item.title === 'Confirm research direction',
        );
        assert.ok(goal.linkedTaskIds.includes(withGoals.weekId + ':selected'));

        const backup = own.app.get(BackupService),
          exported = await backup.export();
        const checked = await backup.preview(exported);
        await backup.restore({ backup: exported, ...checked, confirmation: 'REPLACE ALL DATA' });
        const restoredData = (await backup.export()).data;
        withGoals.id = restoredData.weeklyPlans.find((row) => row.weekId === withGoals.weekId).id;
        assert.deepEqual(
          portableData(restoredData).weeklyPlans.find((row) => row.weekId === withGoals.weekId)
            .objectiveDetails,
          portableData(exported.data).weeklyPlans.find((row) => row.weekId === withGoals.weekId)
            .objectiveDetails,
        );
        const broken = structuredClone(exported);
        broken.data.goals.find((item) => item.id === goal.id).linkedTaskIds = [
          '2027-07-04:missing-task',
        ];
        await assert.rejects(() => backup.preview(broken), /Backup validation failed/);
        const old = structuredClone(exported);
        for (const plan of old.data.weeklyPlans.filter((plan) => !plan.objectives.length)) {
          for (const key of [
            'capacityMinutes',
            'phase',
            'theme',
            'objectiveDetails',
            'retiredTaskIds',
          ])
            delete plan[key];
          for (const task of plan.tasks) delete task.objectiveId;
        }
        const oldPreview = await backup.preview(old);
        await backup.restore({ backup: old, ...oldPreview, confirmation: 'REPLACE ALL DATA' });
        withGoals.id = (await backup.export()).data.weeklyPlans.find(
          (row) => row.weekId === withGoals.weekId,
        ).id;
        assert.ok((await fresh(withGoals)).tasks.length);
      },
    );
  } finally {
    await own.cleanup();
  }
});

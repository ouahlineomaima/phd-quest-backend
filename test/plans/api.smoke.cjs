const { ownedFetch } = require('../research-isolation/legacy.cjs');
// Opt-in owned API smoke test. No external application or real database is accepted.
if (!process.argv.includes('--isolated')) {
  console.error(
    'Refusing live smoke test: pass --isolated and explicit SMOKE_MONGODB_URI for an empty UUID database.',
  );
  process.exit(1);
}
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const {
  calendarDates,
} = require('../../dist-auth/modules/weekly-plans/business/services/plan-validation');
const example = require('../../docs/contracts/weekly-plan.v1.example.json');

(async () => {
  const { target, isolated } = require('../safety/isolated.cjs');
  target(process.env.SMOKE_MONGODB_URI, process.env.API_BASE_URL);
  const ownedApp = await isolated(process.env.SMOKE_MONGODB_URI);
  const { base, connection } = ownedApp;
  const marker = `Phase 4 API validation ${randomUUID()}`;
  const collection = connection.db.collection('weekly_plans');
  const post = (endpoint, body) =>
    ownedFetch(`${base}/weekly-plans/import/${endpoint}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  try {
    let start = '2099-01-04';
    while (await collection.findOne({ weekId: start }))
      start = calendarDates(calendarDates(start)[6])[1];
    const dates = calendarDates(start);
    const plan = {
      ...structuredClone(example),
      title: marker,
      weekId: start,
      startDate: start,
      endDate: dates[6],
    };
    plan.tasks.forEach((task, index) => (task.date = dates[index]));
    assert.equal((await post('preview', '{"schemaVersion":')).status, 400);
    for (const mutate of [
      (p) => (p.schemaVersion = 2),
      (p) => (p.tasks[1].id = p.tasks[0].id),
      (p) => (p.tasks[0].date = '2099-02-30'),
      (p) => (p.tasks[0].estimatedMinutes = -1),
      (p) => (p.tasks[0].status = 'completed'),
    ]) {
      const invalid = structuredClone(plan);
      mutate(invalid);
      const response = await post('preview', invalid);
      assert.equal(response.status, 400);
      assert.ok((await response.json()).details.length > 0);
    }
    const preview = await post('preview', plan);
    assert.equal(preview.status, 200);
    const result = await preview.json();
    assert.equal(result.canImport, true);
    assert.equal(result.totals.estimatedMinutes, 75);
    assert.equal(result.days.length, 7);
    assert.equal(await collection.countDocuments({ title: marker }), 0, 'Preview must not persist');
    const confirmations = await Promise.all([post('confirm', plan), post('confirm', plan)]);
    if (process.argv.includes('--fail-after-confirm'))
      throw new Error('Injected isolated smoke failure after confirmation');
    const statuses = confirmations.map((response) => response.status).sort();
    const diagnostics = await Promise.all(
      confirmations.map(async (response) => {
        const body = await response.clone().json();
        return { status: response.status, code: body.code, message: body.message };
      }),
    );
    assert.deepEqual(statuses, [201, 409], JSON.stringify(diagnostics));
    const saved = await confirmations.find((response) => response.status === 201).json();
    assert.equal(saved.tasks[0].status, 'pending');
    assert.equal(saved.tasks[0].actualMinutes, 0);
    assert.equal(saved.tasks[0].completedAt, null);
    assert.equal(await collection.countDocuments({ weekId: start }), 1);
    assert.equal(
      (await collection.findOne({ _id: new mongoose.Types.ObjectId(saved.id), title: marker }))
        .tasks[0].id,
      plan.tasks[0].id,
    );
    const duplicate = await post('preview', plan);
    assert.equal((await duplicate.json()).canImport, false);
    const complete = () =>
      ownedFetch(`${base}/weekly-plans/${saved.id}/tasks/${saved.tasks[0].id}/complete`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actualMinutes: 35 }),
      });
    const completed = await complete();
    assert.equal(completed.status, 200);
    const awarded = await completed.json();
    assert.equal(awarded.xpAwarded, saved.tasks[0].xpReward);
    const repeated = await complete();
    assert.equal((await repeated.json()).xpAwarded, 0);
    const when = awarded.plan.tasks[0].completedAt;
    const conflict = await post('confirm', plan);
    assert.equal(conflict.status, 409);
    assert.equal((await conflict.json()).code, 'WEEK_EXISTS');
    const detail = await ownedFetch(`${base}/weekly-plans/${saved.id}`);
    assert.equal(detail.status, 200);
    const retrieved = await detail.json();
    assert.equal(retrieved.tasks[0].status, 'completed');
    assert.equal(retrieved.tasks[0].actualMinutes, 35);
    assert.equal(retrieved.tasks[0].completedAt, when);
    let descriptionUrl = `${base}/weekly-plans/${saved.id}/tasks/${saved.tasks[0].id}/description`;
    const describe = (body, url = descriptionUrl) =>
      ownedFetch(url, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const history = () =>
      Promise.all(
        ['xp_transactions', 'daily_activity'].map((name) =>
          connection
            .collection(name)
            .find({}, { projection: { __v: 0 } })
            .toArray(),
        ),
      );
    const historyBefore = await history();
    for (const body of [
      {},
      { description: null },
      { description: 42 },
      { description: 'x'.repeat(2001) },
      { description: 'text', status: 'pending' },
    ])
      assert.equal((await describe(body)).status, 400);
    assert.equal(
      (
        await describe(
          { description: 'missing' },
          descriptionUrl.replace(saved.tasks[0].id + '/description', 'missing-task/description'),
        )
      ).status,
      404,
    );
    const changed = await describe({ description: '  Read the methods.\nRecord the evidence.  ' });
    assert.equal(changed.status, 200);
    const described = await changed.json();
    assert.deepEqual(described.tasks[0], {
      ...retrieved.tasks[0],
      description: 'Read the methods.\nRecord the evidence.',
    });
    assert.deepEqual(described.tasks.slice(1), retrieved.tasks.slice(1));
    assert.deepEqual(await history(), historyBefore);
    const {
      BackupService,
    } = require('../../dist-auth/modules/backup/business/services/backup.service');
    const backup = ownedApp.app.get(BackupService);
    const exported = await backup.export();
    assert.equal(
      exported.data.weeklyPlans.find((item) => item.weekId === saved.weekId).tasks[0].description,
      described.tasks[0].description,
    );
    const previewBackup = await backup.preview(exported);
    await backup.restore({ backup: exported, ...previewBackup, confirmation: 'REPLACE ALL DATA' });
    const restoredPlan = (await backup.export()).data.weeklyPlans.find(
      (item) => item.weekId === saved.weekId,
    );
    assert.notEqual(restoredPlan.id, saved.id);
    saved.id = restoredPlan.id;
    descriptionUrl = `${base}/weekly-plans/${saved.id}/tasks/${saved.tasks[0].id}/description`;
    const restoredHistoryBefore = await history();
    assert.equal(
      (await (await ownedFetch(`${base}/weekly-plans/${saved.id}`)).json()).tasks[0].description,
      described.tasks[0].description,
    );
    const removed = await (await describe({ description: '   ' })).json();
    assert.equal(removed.tasks[0].description, undefined);
    assert.deepEqual(
      removed.tasks[0],
      Object.fromEntries(
        Object.entries(retrieved.tasks[0]).filter(([key]) => key !== 'description'),
      ),
    );
    assert.deepEqual(await history(), restoredHistoryBefore);
    console.log(
      'PASS: optional task descriptions validate, edit and clear without changing progress/history; backup/restore preserves descriptions.',
    );
    const list = await (await ownedFetch(`${base}/weekly-plans`)).json();
    assert.ok(list.some((item) => item.id === saved.id));
    assert.ok(list.every((item) => !('tasks' in item)));
    assert.ok(
      list.every((item, index) => index === 0 || list[index - 1].startDate >= item.startDate),
    );
    assert.equal(
      (await ownedFetch(`${base}/weekly-plans/${new mongoose.Types.ObjectId()}`)).status,
      404,
    );
    assert.equal((await ownedFetch(`${base}/weekly-plans/not-an-id`)).status, 400);
    const indexes = await collection.indexes();
    assert.ok(indexes.some((index) => index.unique && index.key.weekId === 1));
    console.log(
      'PASS: validation, read-only preview, concurrent confirmation, unique index, MongoDB readback, lightweight list/detail, and existing progress preservation.',
    );
  } finally {
    // The verified database was empty before this process created its owner marker.
    // Drop all test-owned state even when an assertion fails before a saved ID is known.
    await ownedApp.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

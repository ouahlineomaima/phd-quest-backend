// Real browser against one owned UUID workspace. Never contacts the user's application API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { isolated } = require('../safety/isolated.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
const frontend = path.resolve(__dirname, '../../../phd-quest-frontend');
const assets = path.join(frontend, 'dist/phd-quest/browser');
const artifacts = path.join(frontend, '.artifacts/unified-goals');
fs.mkdirSync(artifacts, { recursive: true });
const checks = [];
const pass = (name) => {
  checks.push(name);
  console.log('PASS', name);
};
let server, own, browser, page, api;
(async () => {
  try {
    server = http.createServer((req, res) => {
      if (req.url.startsWith('/api')) {
        const target = new URL(req.url, api);
        const proxy = http.request(
          target,
          { method: req.method, headers: { ...req.headers, host: target.host } },
          (r) => {
            res.writeHead(r.statusCode, r.headers);
            r.pipe(res);
          },
        );
        proxy.on('error', () => res.writeHead(502).end());
        req.pipe(proxy);
        return;
      }
      const file = path.join(assets, decodeURIComponent(req.url.split('?')[0]));
      const selected =
        fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(assets, 'index.html');
      res.setHeader(
        'content-type',
        {
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.html': 'text/html',
          '.svg': 'image/svg+xml',
        }[path.extname(selected)] || 'application/octet-stream',
      );
      fs.createReadStream(selected).pipe(res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const uri = new URL(process.env.MONGODB_URI);
    uri.pathname = '/phd_quest_stage4_' + randomUUID().replaceAll('-', '');
    own = await isolated(uri.toString(), { CORS_ORIGINS: origin });
    api = new URL(own.base).origin;
    const call = async (endpoint, method = 'GET', body, status = 200, version) => {
      const response = await fetch(own.base + endpoint, {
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
    const execute = async (command) => {
      const preview = await call('/weekly-plans/planning/preview', 'POST', {
        requestId: randomUUID(),
        ...command,
      });
      assert.equal(preview.canConfirm, true, JSON.stringify(preview.issues));
      return call(
        '/weekly-plans/planning/confirm',
        'POST',
        { command: preview.command, revision: preview.revision, digest: preview.digest },
        201,
      );
    };
    const task = (id, date, minutes = 30) => ({
      id,
      date,
      title: id,
      estimatedMinutes: minutes,
      xpReward: 8,
      priority: 'medium',
      isOptional: false,
      deliverable: 'Notes',
    });
    const period = (date) => call('/weekly-plans/planning/context?date=' + date);
    const fresh = (plan) => call('/weekly-plans/' + plan.id);
    const { Types } = require('mongoose'),
      fixture = require('./unified-goals.fixture.cjs');
    const legacy = fixture.plan('111111111111111111111111', '2026-11-22');
    legacy.objectives = [
      'Conduct a first guided paper-reading exercise',
      'Learn scientific literature search',
    ];
    legacy.objectiveDetails = [
      {
        ...legacy.objectiveDetails[0],
        id: 'guided-reading',
        title: legacy.objectives[0],
        description: 'Guided research interpretation and evidence capture.',
        deliverable: 'First completed structured scientific paper analysis in Notion.',
        validatedAt: '2026-11-25T10:00:00.000Z',
        firstValidatedAt: '2026-11-24T10:00:00.000Z',
      },
      {
        id: 'literature-search',
        title: legacy.objectives[1],
        description: 'Develop repeatable search habits.',
        deliverable: 'Search protocol and bibliography',
        goalId: null,
        validatedAt: null,
        firstValidatedAt: null,
      },
    ];
    legacy.updatedAt = '2026-11-26T12:00:00.000Z';
    legacy.tasks = [
      {
        ...fixture.task('guided-reading-task', '2026-11-28', 'guided-reading'),
        title: 'Perform a guided critical reading and finalize the analysis',
        description:
          'Examine the research method, main results, evidence and limitations. Complete the reading template, identify what remains unclear and summarize what the paper taught you. Receive guidance on your interpretation.',
        estimatedMinutes: 55,
        xpReward: 15,
        priority: 'high',
        deliverable: legacy.objectiveDetails[0].deliverable,
      },
      {
        ...fixture.task('search-task', '2026-11-28', 'literature-search'),
        title: 'Search and organize the first research papers',
      },
    ];
    const broad = await call(
      '/goals',
      'POST',
      { title: 'Develop a structured paper-reading methodology', type: 'research' },
      201,
    );
    legacy.objectiveDetails[0].goalId = broad.id;
    const { id, ...fields } = legacy;
    await own.connection.collection('weekly_plans').insertOne({
      ...fields,
      _id: new Types.ObjectId(id),
      createdAt: new Date(legacy.createdAt),
      updatedAt: new Date(legacy.updatedAt),
      objectiveDetails: legacy.objectiveDetails.map((objective) => ({
        ...objective,
        validatedAt: objective.validatedAt ? new Date(objective.validatedAt) : null,
        firstValidatedAt: objective.firstValidatedAt ? new Date(objective.firstValidatedAt) : null,
      })),
    });
    await call('/goals/' + broad.id, 'PATCH', {
      linkedTaskIds: [legacy.weekId + ':guided-reading-task'],
    });
    const baseline = await call('/gamification/summary'),
      beforeAchievements = await call('/achievements');
    const migration = await call('/goals/migration/preview');
    assert.equal(migration.report.created, 2);
    await call(
      '/goals/migration/confirm',
      'POST',
      { revision: migration.revision, digest: migration.digest },
      201,
    );
    assert.deepEqual(await call('/achievements'), beforeAchievements);
    const focus = await call(
      '/focus-sessions/start',
      'POST',
      {
        sessionId: randomUUID(),
        ownerId: randomUUID(),
        kind: 'focus',
        mode: 'stopwatch',
        targetSeconds: null,
        taskRef: legacy.weekId + ':guided-reading-task',
      },
      201,
    );
    browser = await launchBrowser();
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let discard = true;
    page.on('dialog', (dialog) => (discard ? dialog.accept() : dialog.dismiss()));
    const dialog = () => page.locator('pq-planning-editor dialog[open]'),
      details = () => page.locator('pq-goal-details dialog[open]');
    const toastButtons = () =>
      page.getByRole('button', { name: 'Dismiss notification', exact: true });
    const dismiss = async () => {
      while (await toastButtons().count()) {
        const previous = await toastButtons().count();
        await toastButtons().first().click();
        await page.waitForFunction(
          (count) => document.querySelectorAll('.toast-stack .toast').length < count,
          previous,
        );
      }
    };
    const review = async () => {
      await dialog().getByRole('button', { name: 'Review changes', exact: true }).click();
      await dialog().getByRole('region', { name: 'Planning review' }).waitFor();
    };
    const confirm = async () => {
      await dialog().getByRole('button', { name: 'Confirm planning changes', exact: true }).click();
      await dialog().waitFor({ state: 'hidden' });
      await dismiss();
    };
    const cancel = async () => {
      await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
      await dialog().waitFor({ state: 'hidden' });
      await dismiss();
    };
    const quick = async (name) => {
      await dismiss();
      await page.getByRole('button', { name: 'Quick create', exact: true }).click();
      await page.getByRole('button', { name: new RegExp('^' + name) }).click();
      await dialog().waitFor();
    };
    const goWeek = async (plan, date) => {
      await page.goto(origin + '/weekly-plan?week=' + plan.id);
      await page.getByRole('button', { name: 'Manage Workload', exact: true }).waitFor();
      if (date)
        await page
          .locator('.day-navigation button')
          .nth(
            Math.round(
              (Date.parse(date + 'T12:00:00Z') - Date.parse(plan.startDate + 'T12:00:00Z')) /
                86400000,
            ),
          )
          .click();
    };
    const taskCard = (title) =>
      page
        .locator('pq-plan-task')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const goalCard = (title, scope = page) =>
      scope
        .locator('pq-goal-card')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const taskAction = async (title, action) => {
      const card = taskCard(title);
      await card.getByRole('button', { name: 'Task actions', exact: true }).click();
      await page.getByRole('menuitem', { name: action, exact: true }).click();
      await dialog().waitFor();
    };
    const shot = async (name) => {
      const file = path.join(artifacts, name + '.png');
      await page.screenshot({ path: file, fullPage: false });
      return file;
    };
    const shots = [];
    const goals = () => call('/goals');

    await goWeek(legacy, '2026-11-28');
    await page.getByRole('heading', { name: 'Weekly goals', exact: true }).waitFor();
    assert.equal(
      await page.getByRole('heading', { name: 'Weekly objectives', exact: true }).count(),
      0,
    );
    const migrated = (await goals()).find(
      (goal) => goal.scope === 'weekly' && goal.title === legacy.objectives[0],
    );
    assert.equal(migrated.completedAt, legacy.objectiveDetails[0].validatedAt);
    assert.equal(migrated.deliverable, legacy.objectiveDetails[0].deliverable);
    assert.deepEqual(migrated.linkedTaskIds, [legacy.weekId + ':guided-reading-task']);
    await goalCard(migrated.title)
      .getByRole('button', { name: 'View details', exact: true })
      .click();
    await details()
      .locator('p.description')
      .filter({ hasText: legacy.objectiveDetails[0].description })
      .waitFor();
    await details().getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal((await call('/gamification/summary')).totalXp, baseline.totalXp);
    assert.equal((await call('/gamification/summary')).currentStreak, baseline.currentStreak);
    shots.push(await shot('weekly-desktop-dark'));
    pass(
      'A: Legacy outcomes appear as Weekly Goals with preserved fields, explicit links and validation; migration changes no XP, streaks or achievements',
    );

    await quick('New weekly plan');
    await dialog().getByLabel('Choose a date in the week', { exact: true }).fill('2027-02-02');
    await dialog().getByLabel('Plan title', { exact: true }).fill('Direct Weekly Goals planning');
    await dialog().getByRole('button', { name: 'Add Weekly Goal', exact: true }).click();
    await dialog().getByLabel('Goal title', { exact: true }).fill('New plan outcome');
    for (const [index, title] of [
      'Selected initial research task',
      'Unselected initial research task',
    ].entries()) {
      await dialog().getByRole('button', { name: 'Add initial task', exact: true }).click();
      const fields = dialog().locator('pq-task-fields').nth(index);
      await fields.getByLabel('Task title', { exact: true }).fill(title);
      if (index === 0) {
        await fields.getByLabel('XP reward', { exact: true }).fill('17');
        await fields.getByRole('button', { name: '45m', exact: true }).click();
        assert.equal(await fields.getByLabel('XP reward', { exact: true }).inputValue(), '17');
        await fields.getByRole('checkbox', { name: /^New plan outcome/ }).check();
      }
    }
    assert.equal(
      await dialog().getByLabel('Weekly objective (optional)', { exact: true }).count(),
      0,
    );
    assert.equal(
      await dialog().getByText('Create a corresponding Research Goal', { exact: true }).count(),
      0,
    );
    await review();
    await confirm();
    const initial = (await period('2027-02-02')).plan,
      initialGoal = (await goals()).find((goal) => goal.title === 'New plan outcome');
    assert.equal(initial.tasks.length, 2);
    assert.equal(initial.tasks[0].xpReward, 17);
    assert.equal(initialGoal.scope, 'weekly');
    assert.deepEqual(initialGoal.linkedTaskIds, [initial.weekId + ':' + initial.tasks[0].id]);
    assert.deepEqual(initial.objectives, []);
    assert.equal(new URL(page.url()).pathname, '/weekly-plan');
    pass(
      'B: Manual plan creates Weekly Goals directly and atomically links only selected tasks, preserving custom XP and the current page',
    );

    const add = async (date, id, title) => {
      const result = await execute({
        kind: 'create-task',
        date,
        task: { id, title, estimatedMinutes: 30, xpReward: 8 },
      });
      return result.plans.find((plan) => plan.tasks.some((task) => task.id === id));
    };
    await add('2026-11-27', 'staying-contribution', 'Keep this contribution in the original week');
    await add('2026-11-28', 'moving-contribution', 'Reschedule this research contribution');
    const promotable = await call(
      '/goals',
      'POST',
      {
        title: 'Learn scientific literature search across periods',
        scope: 'weekly',
        weekId: legacy.weekId,
        linkedTaskIds: [
          legacy.weekId + ':staying-contribution',
          legacy.weekId + ':moving-contribution',
        ],
      },
      201,
    );
    await goWeek(legacy, '2026-11-28');
    await taskAction('Reschedule this research contribution', 'Reschedule task');
    await dialog().getByLabel('Destination date', { exact: true }).fill('2026-11-29');
    await review();
    await dialog().getByLabel('Resolution for this goal', { exact: true }).waitFor();
    await cancel();
    assert.equal((await goals()).find((goal) => goal.id === promotable.id).scope, 'weekly');
    await taskAction('Reschedule this research contribution', 'Reschedule task');
    await dialog().getByLabel('Destination date', { exact: true }).fill('2026-11-29');
    await review();
    shots.push(await shot('assisted-promotion'));
    await dialog().getByLabel('Resolution for this goal', { exact: true }).selectOption('monthly');
    await review();
    await confirm();
    let moved = (await period('2026-11-29')).plan;
    assert.equal((await goals()).find((goal) => goal.id === promotable.id).scope, 'monthly');
    await goWeek(moved, '2026-11-29');
    await taskAction('Reschedule this research contribution', 'Reschedule task');
    await dialog().getByLabel('Destination date', { exact: true }).fill('2026-12-01');
    await review();
    assert.equal(
      await dialog()
        .getByLabel('Resolution for this goal', { exact: true })
        .locator('option[value=monthly]')
        .count(),
      0,
    );
    await dialog().getByLabel('Resolution for this goal', { exact: true }).selectOption('research');
    await review();
    await confirm();
    assert.equal((await goals()).find((goal) => goal.id === promotable.id).scope, 'research');
    await goWeek(legacy, '2026-11-28');
    const broader = page.locator('pq-weekly-goals .broader-goals');
    assert.equal(await broader.getAttribute('open'), null);
    await broader.locator('summary').click();
    await goalCard(promotable.title, broader).waitFor();
    shots.push(await shot('broader-contributing-goals'));
    pass(
      'C: Promotion cancellation is read-only; explicit Weekly-to-Monthly and Monthly-to-Research rescheduling keeps goal identity and existing contributions',
    );

    await page
      .locator('pq-weekly-goals')
      .getByRole('button', { name: 'Add goal', exact: true })
      .click();
    assert.equal(await dialog().getByLabel('Goal type', { exact: true }).inputValue(), 'weekly');
    assert.equal(
      await dialog().getByLabel('Choose a date in the goal week', { exact: true }).inputValue(),
      legacy.weekId,
    );
    await dialog().getByLabel('Goal title', { exact: true }).fill('Managed Weekly Goal');
    await dialog()
      .getByLabel('Expected deliverable', { exact: true })
      .fill('A reviewed research note');
    shots.push(await shot('unified-goal-editor'));
    await review();
    await confirm();
    await goalCard('Managed Weekly Goal')
      .getByRole('button', { name: 'Goal actions', exact: true })
      .click();
    shots.push(await shot('weekly-goal-menu'));
    await page.getByRole('menuitem', { name: 'Link activities', exact: true }).click();
    await dialog().locator('pq-task-links-picker').getByLabel('Task week').selectOption(legacy.id);
    await dialog()
      .getByRole('checkbox', { name: /^Search and organize the first research papers/ })
      .check();
    await review();
    await confirm();
    const second = taskCard(legacy.tasks[1].title);
    await second.getByLabel(/Actual minutes/).fill('35');
    await second.getByRole('button', { name: 'Complete task', exact: true }).click();
    await goalCard('Managed Weekly Goal')
      .getByText('Ready for validation', { exact: true })
      .waitFor();
    const managed = (await goals()).find((goal) => goal.title === 'Managed Weekly Goal');
    assert.equal(managed.status, 'active');
    assert.equal(managed.progress.percentage, 100);
    await goalCard('Managed Weekly Goal')
      .getByRole('button', { name: 'Goal actions', exact: true })
      .click();
    await page.getByRole('menuitem', { name: 'Validate goal', exact: true }).click();
    await review();
    await confirm();
    assert.equal((await goals()).find((goal) => goal.id === managed.id).status, 'completed');
    await goalCard('Managed Weekly Goal')
      .getByRole('button', { name: 'View details', exact: true })
      .click();
    await details().getByText('A reviewed research note', { exact: true }).waitFor();
    await details().getByRole('button', { name: 'Close', exact: true }).click();
    await page
      .locator('pq-weekly-goals')
      .getByRole('link', { name: 'View all goals', exact: false })
      .click();
    assert.equal(
      await page.getByRole('button', { name: 'Weekly', exact: true }).getAttribute('aria-pressed'),
      'true',
    );
    assert.equal(await page.getByLabel('Goal week', { exact: true }).inputValue(), legacy.weekId);
    shots.push(await shot('goals-type-filters'));
    await goWeek(legacy, '2026-11-28');
    pass(
      'D: Shared Weekly Goal cards support detail, activity linking, derived progress, explicit validation, menus and filtered View all navigation',
    );

    const first = taskCard(legacy.tasks[0].title);
    assert.equal(await first.locator('h3 + .description').count(), 1);
    assert.equal(await first.getByText('Manage task', { exact: true }).count(), 0);
    assert.equal(
      await first.getByRole('button', { name: 'Edit description', exact: true }).count(),
      0,
    );
    assert.equal(await first.locator('code').count(), 0);
    const metadata = await first.locator('.task-meta > span').allTextContents();
    assert.match(metadata[0], /55 min estimated/);
    assert.match(metadata[1], /15 XP potential/);
    assert.match(metadata[2], /0 min recorded/);
    assert.equal(
      await first
        .getByRole('button', { name: 'DELIVERABLE & LINKED GOALS', exact: true })
        .getAttribute('aria-expanded'),
      'true',
    );
    shots.push(await shot('pending-task-expanded'));
    await first.getByRole('button', { name: 'DELIVERABLE & LINKED GOALS', exact: true }).click();
    assert.equal(
      await second
        .getByRole('button', { name: 'DELIVERABLE & LINKED GOALS', exact: true })
        .getAttribute('aria-expanded'),
      'true',
    );
    shots.push(await shot('task-details-collapsed'));
    await second.getByRole('button', { name: 'Task actions', exact: true }).click();
    assert.equal(
      await page.getByRole('menuitem', { name: 'Reschedule task', exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await page.getByRole('menuitem', { name: 'Delete task', exact: true }).isDisabled(),
      true,
    );
    await page.getByRole('menuitem', { name: 'Edit task', exact: true }).click();
    assert.equal(
      await dialog().getByLabel('XP reward', { exact: true }).getAttribute('readonly'),
      '',
    );
    assert.equal(
      await dialog()
        .getByRole('group', { name: 'Estimated duration', exact: true })
        .getByLabel('Hours', { exact: true })
        .isDisabled(),
      true,
    );
    await dialog()
      .getByLabel('Description (optional)', { exact: true })
      .fill('Updated completed-task description.\nPreserved history and actual research time.');
    await review();
    await confirm();
    assert.equal(
      await first
        .getByRole('button', { name: 'DELIVERABLE & LINKED GOALS', exact: true })
        .getAttribute('aria-expanded'),
      'false',
    );
    assert.equal(
      (await fresh(legacy)).tasks.find((task) => task.id === 'search-task').actualMinutes,
      35,
    );
    await first.getByRole('button', { name: 'DELIVERABLE & LINKED GOALS', exact: true }).click();
    await first.getByRole('button', { name: 'Task actions', exact: true }).click();
    assert.equal(
      await page.getByRole('menuitem', { name: 'Reschedule task', exact: true }).isDisabled(),
      true,
    );
    shots.push(await shot('task-three-dot-menu'));
    await page.keyboard.press('Escape');
    assert.equal(
      await first
        .getByRole('button', { name: 'Task actions', exact: true })
        .evaluate((element) => document.activeElement === element),
      true,
    );
    await taskAction(legacy.tasks[1].title, 'Duplicate task');
    await dialog().getByLabel('Task title', { exact: true }).fill('Fresh duplicated research note');
    await review();
    await confirm();
    const copy = (await fresh(legacy)).tasks.find(
      (task) => task.title === 'Fresh duplicated research note',
    );
    assert.notEqual(copy.id, 'search-task');
    assert.equal(copy.actualMinutes, 0);
    assert.equal(copy.firstCompletedAt, null);
    assert.equal(
      (await goals()).some((goal) => goal.linkedTaskIds.includes(legacy.weekId + ':' + copy.id)),
      false,
    );
    pass(
      'E: Task layout, three-dot menu, independent expanded details, completed-description editing, protected actions and history-free duplication work',
    );

    const heading = page.locator('.daily-focus-heading'),
      addButton = heading.getByRole('button', { name: 'Add task', exact: true }),
      goalButton = page
        .locator('pq-weekly-goals')
        .getByRole('button', { name: 'Add goal', exact: true }),
      quickButton = page.getByRole('button', { name: 'Quick create', exact: true });
    const hb = await heading.boundingBox(),
      ab = await addButton.boundingBox();
    assert.ok(ab.x > hb.x + hb.width / 2 && Math.abs(ab.y - hb.y) < 5);
    for (const button of [addButton, goalButton, quickButton])
      assert.match(await button.getAttribute('class'), /create-outline/);
    await quickButton.click();
    const menu = page.locator('#quick-create-actions');
    assert.deepEqual(await menu.locator('button strong').allTextContents(), [
      'New task',
      'New weekly plan',
      'New goal',
    ]);
    shots.push(await shot('quick-create-dropdown'));
    await page.keyboard.press('Escape');
    await page.goto(origin + '/skills');
    await quick('New goal');
    await dialog().getByLabel('Goal title', { exact: true }).fill('A Weekly Goal before its plan');
    await dialog().getByLabel('Goal type', { exact: true }).selectOption('weekly');
    await dialog().getByLabel('Choose a date in the goal week', { exact: true }).fill('2029-06-05');
    const countBefore = (await call('/weekly-plans')).length;
    await review();
    await confirm();
    assert.equal((await call('/weekly-plans')).length, countBefore);
    assert.equal(new URL(page.url()).pathname, '/skills');
    assert.equal(
      (await goals()).find((goal) => goal.title === 'A Weekly Goal before its plan').weekId,
      '2029-06-03',
    );
    await quick('New task');
    await dialog()
      .getByLabel('Task title', { exact: true })
      .fill('Independent task creates its own research week');
    await dialog().getByLabel('Scheduled date', { exact: true }).fill('2029-07-03');
    await dialog().getByRole('button', { name: '45m', exact: true }).click();
    assert.equal(await dialog().getByLabel('XP reward', { exact: true }).inputValue(), '8');
    await review();
    await confirm();
    assert.ok((await period('2029-07-03')).plan);
    assert.equal(new URL(page.url()).pathname, '/skills');
    pass(
      'F: Matching violet creation buttons and three descriptive Quick Create actions preserve context; goals alone create no hidden plans',
    );

    const full = (
      await execute({
        kind: 'create-plan',
        date: '2029-08-07',
        plan: { title: 'Capacity guard', tasks: [{ ...task('full-week', '2029-08-07', 360) }] },
      })
    ).plans[0];
    await goWeek(full, '2029-08-07');
    await addButton.click();
    await dialog().getByLabel('Task title', { exact: true }).fill('Resolve combined workload');
    await review();
    assert.equal(
      await dialog()
        .getByRole('button', { name: 'Confirm planning changes', exact: true })
        .isDisabled(),
      true,
    );
    await dialog()
      .getByRole('group', { name: 'Estimate for full-week', exact: true })
      .getByLabel('Minutes', { exact: true })
      .fill('30');
    await dialog()
      .getByRole('group', { name: 'Estimate for full-week', exact: true })
      .getByLabel('Hours', { exact: true })
      .fill('5');
    await review();
    await confirm();
    assert.equal((await fresh(full)).workload.plannedMinutes, 360);
    assert.equal((await call('/focus-sessions/current')).sessionId, focus.sessionId);
    assert.equal((await call('/focus-sessions/current')).state, 'running');
    await page.getByRole('link', { name: 'Return to active focus timer', exact: true }).waitFor();
    const backup = await call('/backup/export'),
      backupPreview = await call('/backup/preview', 'POST', { backup }, 201);
    assert.equal(backupPreview.goalMigration.created, 0);
    assert.ok(backup.data.goals.some((goal) => goal.scope === 'weekly'));
    pass(
      'G: Active task timer survives navigation and creation; automatic planning, combined capacity adjustment, custom XP and backup validation remain intact',
    );

    await goWeek(legacy, '2026-11-28');
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [1024, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        await page.evaluate((value) => {
          document.documentElement.dataset.theme = value;
          localStorage.setItem('phd-quest-theme', value);
        }, theme);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
          'Page fits ' + width + ' ' + theme,
        );
        const focusBox = await page.locator('.daily-focus-heading').boundingBox(),
          goalsBox = await page.locator('pq-weekly-goals').boundingBox();
        if (width >= 1366)
          assert.ok(goalsBox.x > focusBox.x + focusBox.width, 'Weekly Goals beside daily focus');
        for (const control of await page
          .locator('.topbar .indicator,.topbar #quick-create,.topbar .focus-mini')
          .all()) {
          const box = await control.boundingBox();
          assert.ok(
            box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1,
            'Header fit ' + width,
          );
        }
        if (width >= 1366) assert.equal(await quickButton.locator('span').isVisible(), true);
        if (width === 390) assert.equal(await quickButton.locator('span').isVisible(), false);
        await quickButton.click();
        const box = await menu.boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y + box.height <= height + 1,
        );
        await page.keyboard.press('Escape');
        shots.push(await shot('weekly-' + width + '-' + theme));
      }
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await first.getByRole('button', { name: 'Task actions', exact: true }).click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(
      await first
        .getByRole('button', { name: 'Task actions', exact: true })
        .evaluate((element) => document.activeElement === element),
      true,
    );
    const menuBox = await page
      .locator('pq-action-menu .action-menu:popover-open')
      .boundingBox()
      .catch(() => null);
    assert.equal(menuBox, null);
    shots.push(
      await taskCard(legacy.tasks[0].title)
        .locator('article')
        .screenshot({ path: path.join(artifacts, 'task-mobile-light.png') })
        .then(() => path.join(artifacts, 'task-mobile-light.png')),
    );
    shots.push(
      await page
        .locator('pq-weekly-goals')
        .screenshot({ path: path.join(artifacts, 'goals-mobile-light.png') })
        .then(() => path.join(artifacts, 'goals-mobile-light.png')),
    );
    assert.deepEqual(errors, []);
    pass(
      'Five desktop/mobile viewports in both themes preserve visual layout, header/timer visibility, popup bounds and keyboard focus without browser errors',
    );
    const active = await call('/focus-sessions/current');
    await call(
      '/focus-sessions/' + active.sessionId + '/stop',
      'POST',
      {},
      201,
      active.editVersion,
    );
    fs.writeFileSync(
      path.join(artifacts, 'browser-results.json'),
      JSON.stringify({ checks, pageErrors: errors, screenshots: shots, isolated: true }, null, 2),
    );
    console.log('UNIFIED GOALS BROWSER COMPLETE:', checks.length, 'checks');
  } finally {
    if (page)
      await page
        .screenshot({ path: path.join(artifacts, 'last-screen.png'), fullPage: true })
        .catch(() => {});
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (own) await own.cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

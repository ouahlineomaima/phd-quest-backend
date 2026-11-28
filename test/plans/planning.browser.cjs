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
const artifacts = path.join(frontend, '.artifacts/planning');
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
    const category = await call(
      '/research-skills/categories',
      'POST',
      { name: 'Planning browser checks' },
      201,
    );
    const skill = await call(
      '/research-skills',
      'POST',
      { name: 'Planning context retained', categoryId: category.id },
      201,
    );
    const focus = await call(
      '/focus-sessions/start',
      'POST',
      {
        sessionId: randomUUID(),
        ownerId: randomUUID(),
        kind: 'focus',
        mode: 'stopwatch',
        targetSeconds: null,
        taskRef: null,
      },
      201,
    );
    browser = await launchBrowser();
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(18000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let discard = true;
    page.on('dialog', (dialog) => (discard ? dialog.accept() : dialog.dismiss()));
    const dialog = () => page.locator('pq-planning-editor dialog[open]');
    const importDialog = () => page.locator('pq-import-dialog dialog[open]');
    const dismissToasts = async () => {
      const buttons = page.getByRole('button', { name: 'Dismiss notification', exact: true });
      while (await buttons.count()) {
        const count = await buttons.count();
        await buttons.first().click();
        await page.waitForFunction(
          (previous) => document.querySelectorAll('.toast-stack .toast').length < previous,
          count,
        );
      }
    };
    const quick = async (name) => {
      await dismissToasts();
      await page.getByRole('button', { name: 'Quick create', exact: true }).click();
      await page.getByRole('button', { name, exact: true }).click();
      await dialog().waitFor();
    };
    const review = async () => {
      await dialog().getByRole('button', { name: 'Review changes', exact: true }).click();
      await dialog().getByRole('region', { name: 'Planning review' }).waitFor();
    };
    const confirm = async () => {
      await dialog().getByRole('button', { name: 'Confirm planning changes', exact: true }).click();
      await dialog().waitFor({ state: 'hidden' });
      await dismissToasts();
    };
    const gotoWeek = async (plan) => {
      await page.goto(origin + '/weekly-plan?week=' + plan.id);
      await page.getByRole('button', { name: 'Manage Workload', exact: true }).waitFor();
    };
    const openTask = async (plan, title, action) => {
      await gotoWeek(plan);
      const current = (await fresh(plan)).tasks.find((item) => item.title === title);
      const date = current.date;
      // Select the exact saved day, independent of today's date and local time zone.
      const dayIndex = Math.round(
        (Date.parse(date + 'T12:00:00Z') - Date.parse(plan.startDate + 'T12:00:00Z')) / 86400000,
      );
      await page.locator('.day-navigation button').nth(dayIndex).click();
      const card = page
        .locator('pq-plan-task')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
      await card.locator('summary').filter({ hasText: 'Manage task' }).click();
      await card.getByRole('button', { name: action, exact: true }).click();
      await dialog().waitFor();
    };

    await page.goto(origin + '/skills');
    await page.locator('.node-select').filter({ hasText: skill.name }).click();
    await page.getByRole('tab', { name: 'Activities', exact: true }).click();
    const before = await call('/gamification/summary');
    await quick('New Research Task');
    await dialog().getByLabel('Task title', { exact: true }).fill('Browser new task without plan');
    await dialog().getByLabel('Scheduled date', { exact: true }).fill('2031-01-07');
    await dialog().getByRole('button', { name: '45m', exact: true }).click();
    assert.equal(await dialog().getByLabel('XP reward', { exact: true }).inputValue(), '8');
    await dialog().getByLabel('XP reward', { exact: true }).fill('11');
    await dialog().getByRole('button', { name: '1h 0m', exact: true }).click();
    await dialog().getByRole('button', { name: '45m', exact: true }).click();
    assert.equal(await dialog().getByLabel('XP reward', { exact: true }).inputValue(), '11');
    assert.equal((await period('2031-01-07')).plan, null);
    await review();
    assert.equal((await period('2031-01-07')).plan, null);
    await confirm();
    const auto = (await period('2031-01-07')).plan;
    assert.equal(auto.tasks[0].xpReward, 11);
    assert.equal(auto.tasks[0].estimatedMinutes, 45);
    assert.equal(new URL(page.url()).pathname, '/skills');
    assert.equal(
      await page
        .getByRole('tab', { name: 'Activities', exact: true })
        .getAttribute('aria-selected'),
      'true',
    );
    assert.equal((await call('/gamification/summary')).totalXp, before.totalXp);
    assert.equal((await call('/gamification/summary')).currentStreak, before.currentStreak);
    pass(
      'A: Quick Create atomically creates a missing week, keeps custom XP and Skill Tree context, and awards no XP/streak',
    );

    const ctx = await period('2031-02-04');
    const imported = {
      schemaVersion: 1,
      weekId: ctx.weekId,
      title: 'Full imported browser week',
      startDate: ctx.startDate,
      endDate: ctx.endDate,
      objectives: ['Existing imported objective'],
      tasks: [
        task('completed-budget', '2031-02-04', 180),
        task('pending-budget', '2031-02-04', 180),
      ],
      notes: '',
    };
    let full = (
      await execute({
        kind: 'import',
        date: ctx.startDate,
        importedPlan: imported,
        importMode: 'merge',
      })
    ).plans[0];
    await call('/weekly-plans/' + full.id + '/tasks/completed-budget/complete', 'PATCH', {
      actualMinutes: 200,
    });
    full = await fresh(full);
    const earned = (await call('/gamification/summary')).totalXp;
    await gotoWeek(full);
    await page.getByRole('button', { name: 'New Task', exact: true }).click();
    await dialog().getByLabel('Task title', { exact: true }).fill('Extra task reduced budget');
    await dialog().getByLabel('Scheduled date', { exact: true }).fill('2031-02-04');
    await review();
    assert.equal(
      await dialog()
        .getByRole('button', { name: 'Confirm planning changes', exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(
      await dialog()
        .getByRole('group', { name: 'Estimate for completed-budget', exact: true })
        .getByLabel('Hours', { exact: true })
        .isDisabled(),
      true,
    );
    const pending = dialog().getByRole('group', {
      name: 'Estimate for pending-budget',
      exact: true,
    });
    await pending.getByLabel('Hours', { exact: true }).fill('2');
    await pending.getByLabel('Minutes', { exact: true }).fill('30');
    await review();
    await confirm();
    full = await fresh(full);
    assert.equal(full.workload.plannedMinutes, 360);
    assert.equal(full.tasks.find((item) => item.id === 'completed-budget').actualMinutes, 200);
    await page.getByRole('button', { name: 'New Task', exact: true }).click();
    await dialog().getByLabel('Task title', { exact: true }).fill('Extra task raised capacity');
    await dialog().getByLabel('Scheduled date', { exact: true }).fill('2031-02-04');
    await review();
    await dialog()
      .getByRole('group', { name: 'Proposed weekly capacity', exact: true })
      .getByLabel('Minutes', { exact: true })
      .fill('30');
    await review();
    await confirm();
    full = await fresh(full);
    assert.equal(full.capacityMinutes, 390);
    assert.equal(full.workload.plannedMinutes, 390);
    assert.equal((await call('/gamification/summary')).totalXp, earned);
    await page.getByRole('button', { name: 'Manage Workload', exact: true }).click();
    await dialog()
      .getByRole('group', { name: 'Proposed weekly capacity', exact: true })
      .getByLabel('Hours', { exact: true })
      .fill('9');
    discard = false;
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
    assert.equal(await dialog().count(), 1);
    discard = true;
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
    assert.equal((await fresh(full)).capacityMinutes, 390);
    pass(
      'B: Full imported week resolves overload atomically by estimate reduction or explicit capacity increase; cancel discards only explicitly',
    );

    await quick('New Weekly Plan');
    await dialog().getByLabel('Choose a date in the week', { exact: true }).fill('2031-03-04');
    await dialog().getByLabel('Plan title', { exact: true }).fill('Browser objectives and goals');
    await dialog().getByRole('button', { name: 'Add initial objective', exact: true }).click();
    const objective = dialog().locator('pq-objective-fields').first();
    await objective.getByLabel('Objective title', { exact: true }).fill('Explicit contributions');
    await objective.getByLabel('Research Goal integration', { exact: true }).selectOption('create');
    assert.equal(
      await objective.getByLabel('Research Goal title', { exact: true }).inputValue(),
      'Explicit contributions',
    );
    for (const [index, title] of ['Selected contribution', 'Unselected contribution'].entries()) {
      await dialog().getByRole('button', { name: 'Add initial task', exact: true }).click();
      const fields = dialog().locator('pq-task-fields').nth(index);
      await fields.getByLabel('Task title', { exact: true }).fill(title);
      await fields.locator('summary').click();
      await fields
        .getByLabel('Weekly objective (optional)', { exact: true })
        .selectOption({ label: 'Explicit contributions' });
    }
    await objective.getByLabel('Selected contribution', { exact: true }).check();
    await review();
    await confirm();
    let planned = (await period('2031-03-04')).plan;
    let goals = await call('/goals');
    const goal = goals.find((item) => item.title === 'Explicit contributions');
    assert.equal(goal.status, 'active');
    assert.equal(goal.linkedTaskIds.length, 1);
    assert.equal(goal.linkedTaskIds[0], planned.weekId + ':' + planned.tasks[0].id);
    assert.equal(planned.objectiveDetails[0].validatedAt, null);
    await gotoWeek(planned);
    for (const mode of ['existing', 'independent']) {
      await page.getByRole('button', { name: 'Add Objective', exact: true }).first().click();
      await dialog()
        .getByLabel('Objective title', { exact: true })
        .fill('Browser ' + mode);
      await dialog().getByLabel('Research Goal integration', { exact: true }).selectOption(mode);
      if (mode === 'existing')
        await dialog().getByLabel('Existing Research Goal', { exact: true }).selectOption(goal.id);
      await review();
      await confirm();
    }
    planned = await fresh(planned);
    assert.equal(planned.objectiveDetails.length, 3);
    assert.equal((await call('/gamification/summary')).totalXp, earned);
    await page.goto(origin + '/goals');
    await page.getByText('Explicit contributions', { exact: true }).waitFor();
    pass(
      'C: Manual plan creates an optional Research Goal, links only selected tasks, and supports existing or independent objectives',
    );

    let mergePlan = (
      await execute({
        kind: 'create-plan',
        date: '2031-04-01',
        plan: {
          title: 'Manual records preserved',
          capacityMinutes: 60,
          tasks: [task('manual-task', '2031-04-01')],
          objectives: [{ title: 'Manual objective' }],
        },
      })
    ).plans[0];
    const incoming = {
      schemaVersion: 1,
      weekId: mergePlan.weekId,
      title: 'Incoming file',
      startDate: mergePlan.startDate,
      endDate: mergePlan.endDate,
      objectives: ['Imported objective'],
      tasks: [task('incoming-task', '2031-04-01', 45)],
      notes: '',
    };
    const file = {
      name: 'planning.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(incoming)),
    };
    for (let index = 0; index < 2; index++) {
      await gotoWeek(mergePlan);
      await page.getByRole('button', { name: 'Import Weekly Plan', exact: true }).click();
      await importDialog().locator('input[type=file]').setInputFiles(file);
      await importDialog()
        .getByRole('heading', { name: 'Safe weekly plan merge', exact: true })
        .waitFor();
      if (index === 0) {
        await importDialog()
          .locator('select')
          .filter({ has: page.locator('option[value=new]') })
          .selectOption('new');
        await importDialog()
          .getByRole('group', { name: 'Proposed weekly capacity', exact: true })
          .getByLabel('Hours', { exact: true })
          .fill('1');
        await importDialog()
          .getByRole('group', { name: 'Proposed weekly capacity', exact: true })
          .getByLabel('Minutes', { exact: true })
          .fill('30');
        await importDialog()
          .getByRole('button', { name: 'Review merge and workload changes', exact: true })
          .click();
      }
      await importDialog().getByRole('button', { name: 'Confirm import', exact: true }).click();
      await importDialog().waitFor({ state: 'hidden' });
      await dismissToasts();
      mergePlan = await fresh(mergePlan);
      assert.equal(mergePlan.tasks.length, 2);
      assert.equal(mergePlan.objectiveDetails.length, 2);
      assert.equal(mergePlan.tasks[0].id, 'manual-task');
      assert.equal(mergePlan.capacityMinutes, 90);
    }
    pass(
      'D: JSON merge preserves manual tasks, resolves ambiguous objective identity and capacity explicitly, and repeats without duplicates',
    );

    await openTask(full, 'completed-budget', 'Edit task');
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
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
    const protectedCommand = {
      requestId: randomUUID(),
      kind: 'edit-task',
      planId: full.id,
      editVersion: full.editVersion,
      taskId: 'completed-budget',
      task: { xpReward: 99 },
    };
    await call('/weekly-plans/planning/preview', 'POST', protectedCommand, 409);
    await call(
      '/weekly-plans/planning/preview',
      'POST',
      { ...protectedCommand, task: { estimatedMinutes: 1 } },
      409,
    );
    await call(
      '/weekly-plans/planning/preview',
      'POST',
      { ...protectedCommand, kind: 'delete-task', task: undefined, confirmation: 'DELETE TASK' },
      409,
    );
    assert.equal(
      (await fresh(full)).tasks.find((item) => item.id === 'completed-budget').actualMinutes,
      200,
    );
    assert.equal((await call('/gamification/summary')).totalXp, earned);
    pass(
      'E: Completed estimates/XP are read-only and server-protected; actual time and historic rewards survive rejected edits/deletion',
    );

    const moving = planned.tasks[0];
    const oldRef = planned.weekId + ':' + moving.id;
    const linkedSkill = await call(
      '/research-skills',
      'POST',
      {
        name: 'Migrating skill reference',
        categoryId: category.id,
        associations: [{ sourceType: 'weekly_task', sourceId: oldRef, targetLevel: 2 }],
      },
      201,
    );
    await openTask(planned, moving.title, 'Reschedule task');
    await dialog().getByLabel('Destination date', { exact: true }).fill('2031-03-11');
    await dialog().getByLabel('Destination objective', { exact: true }).selectOption('');
    await review();
    await confirm();
    const moved = (await period('2031-03-11')).plan;
    const newRef = moved.weekId + ':' + moving.id;
    assert.equal(moved.tasks[0].id, moving.id);
    assert.equal(moved.tasks[0].objectiveId, null);
    assert.equal((await fresh(planned)).tasks.length, 1);
    assert.equal(
      (await call('/goals')).find((item) => item.id === goal.id).linkedTaskIds[0],
      newRef,
    );
    assert.equal(
      (await call('/research-skills/' + linkedSkill.id)).associations[0].sourceId,
      newRef,
    );
    pass(
      'F: Rescheduling keeps task identity and migrates goal/skill references while explicitly removing incompatible objective association',
    );

    // Review conflicts preserve user input until a deliberate, field-aware rebase.
    await gotoWeek(mergePlan);
    await page.getByRole('button', { name: 'Edit Plan', exact: true }).click();
    await dialog().getByLabel('Plan title', { exact: true }).fill('Unsaved client title');
    const latest = await fresh(mergePlan);
    await execute({
      kind: 'edit-plan',
      planId: latest.id,
      editVersion: latest.editVersion,
      plan: { notes: 'Saved by another editor' },
    });
    await dialog().getByRole('button', { name: 'Review changes', exact: true }).click();
    await dialog().getByRole('button', { name: 'Inspect latest weekly plan', exact: true }).click();
    await dialog()
      .getByRole('button', { name: 'Use latest plan version and keep my draft', exact: true })
      .click();
    assert.equal(
      await dialog().getByLabel('Plan title', { exact: true }).inputValue(),
      'Unsaved client title',
    );
    assert.equal(
      await dialog().getByLabel('Plan notes', { exact: true }).inputValue(),
      'Saved by another editor',
    );
    const second = await fresh(mergePlan);
    await execute({
      kind: 'edit-plan',
      planId: second.id,
      editVersion: second.editVersion,
      plan: { notes: 'Second concurrent saved note' },
    });
    await dialog().getByRole('button', { name: 'Review changes', exact: true }).click();
    await dialog().getByRole('button', { name: 'Inspect latest weekly plan', exact: true }).click();
    await dialog()
      .getByRole('button', { name: 'Use latest plan version and keep my draft', exact: true })
      .click();
    assert.equal(
      await dialog().getByLabel('Plan title', { exact: true }).inputValue(),
      'Unsaved client title',
    );
    assert.equal(
      await dialog().getByLabel('Plan notes', { exact: true }).inputValue(),
      'Second concurrent saved note',
    );
    await review();
    await confirm();
    pass(
      'Stale edit retains user fields and deliberately rebases untouched fields before a new review',
    );

    await quick('New Research Task');
    await dialog()
      .getByLabel('Task title', { exact: true })
      .fill('Long research task title '.repeat(6).slice(0, 155));
    const checkLayouts = async (modal, label) => {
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
          const box = await modal.boundingBox();
          assert.ok(
            box.x >= 0 &&
              box.y >= 0 &&
              box.x + box.width <= width + 1 &&
              box.y + box.height <= height + 1,
            JSON.stringify(box),
          );
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            true,
          );
          assert.equal(
            await modal.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
            true,
          );
          if (label === 'editor' || width === 390 || width === 1440)
            await page.screenshot({ path: path.join(artifacts, `${label}-${width}-${theme}.png`) });
        }
      }
    };
    await checkLayouts(dialog(), 'editor');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Quick create', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'quick-create');

    await gotoWeek(full);
    await page.getByRole('button', { name: 'Manage Workload', exact: true }).click();
    await checkLayouts(dialog(), 'workload');
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await quick('New Weekly Plan');
    await dialog().getByRole('button', { name: 'Add initial objective', exact: true }).click();
    const longObjective = 'Research objective with detailed expected outcomes '
      .repeat(5)
      .slice(0, 285);
    await dialog().getByLabel('Objective title', { exact: true }).fill(longObjective);
    await dialog()
      .getByLabel('Research Goal integration', { exact: true })
      .selectOption('existing');
    await dialog().getByLabel('Existing Research Goal', { exact: true }).selectOption(goal.id);
    await dialog().getByRole('button', { name: 'Add initial task', exact: true }).click();
    await dialog()
      .getByLabel('Task title', { exact: true })
      .fill('Detailed initial research task '.repeat(5).slice(0, 155));
    await dialog().locator('pq-task-fields summary').click();
    await dialog()
      .getByLabel('Weekly objective (optional)', { exact: true })
      .selectOption({ index: 1 });
    await checkLayouts(dialog(), 'objectives-and-goals');
    await dialog().getByRole('button', { name: 'Cancel', exact: true }).last().click();
    await gotoWeek(mergePlan);
    await page.getByRole('button', { name: 'Import Weekly Plan', exact: true }).click();
    await importDialog().locator('input[type=file]').setInputFiles(file);
    await importDialog()
      .getByRole('heading', { name: 'Safe weekly plan merge', exact: true })
      .waitFor();
    await checkLayouts(importDialog(), 'import');
    await importDialog().getByRole('button', { name: 'Cancel', exact: true }).click();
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
        }, theme);
        for (const control of await page
          .locator('.topbar .indicator, .topbar #quick-create, .topbar .focus-mini')
          .all()) {
          const box = await control.boundingBox();
          assert.ok(
            box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1,
            'Header control fits ' + width,
          );
        }
        await page.getByRole('button', { name: 'Quick create', exact: true }).click();
        const menu = await page.locator('#quick-create-actions').boundingBox();
        assert.ok(
          menu &&
            menu.x >= 0 &&
            menu.y >= 0 &&
            menu.x + menu.width <= width + 1 &&
            menu.y + menu.height <= height + 1,
          'Quick Create popover fits',
        );
        await page.keyboard.press('Escape');
      }
    }
    pass(
      'Workload, long objectives, goal selectors, import preview, header and Quick Create fit all ten viewport/theme combinations',
    );
    assert.equal((await call('/focus-sessions/current')).sessionId, focus.sessionId);
    assert.equal(
      await page
        .getByRole('link', { name: 'Return to active focus timer', exact: true })
        .isVisible(),
      true,
    );
    assert.deepEqual(errors, []);
    pass(
      'Ten responsive/theme combinations fit, Escape restores focus, active Focus remains running, and no browser errors occur',
    );
    const active = await call('/focus-sessions/current');
    await call('/focus-sessions/' + focus.sessionId + '/stop', 'POST', {}, 201, active.editVersion);
    fs.writeFileSync(
      path.join(artifacts, 'results.json'),
      JSON.stringify({ checks, pageErrors: errors, isolated: true }, null, 2),
    );
    console.log('PLANNING BROWSER COMPLETE:', checks.length, 'checks');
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

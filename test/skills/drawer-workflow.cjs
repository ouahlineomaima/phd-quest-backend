// Runs only inside the existing owned Skill Tree browser database.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ page: originalPage, origin, a, b, pass }) => {
  const context = await originalPage
    .context()
    .browser()
    .newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage(),
    errors = [],
    writes = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  const call = async (endpoint, method = 'GET', body, version, expected = 200) => {
    const response = await page.request.fetch(origin + '/api' + endpoint, {
      method,
      headers: { ...(version ? { 'If-Match': JSON.stringify(version) } : {}) },
      ...(body === undefined ? {} : { data: body }),
    });
    const data = await response.json();
    assert.equal(response.status(), expected, JSON.stringify(data));
    return data;
  };
  const drawer = page.locator('#skill-details');
  const tab = (name) => drawer.getByRole('tab', { name, exact: true });
  const node = (id) => page.locator('#skill-node-' + id);
  const select = async (skill) => {
    await node(skill.id).click();
    await drawer.getByRole('heading', { name: skill.name, exact: true }).waitFor();
    await drawer.locator(':scope:focus').waitFor();
  };
  const linkTask = async (week, title) => {
    await drawer.getByRole('button', { name: 'Link activity', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Link activity', exact: true });
    await dialog.getByLabel(/^Task week/).selectOption(week.id);
    await dialog.getByRole('checkbox', { name: new RegExp(title) }).check();
    await dialog.getByRole('button', { name: 'Save activity links', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await drawer.locator('.association').filter({ hasText: title }).waitFor();
  };
  let running;
  try {
    const tree = await call('/research-skills');
    const academic = tree.skills.find((skill) => skill.name === 'Academic Search');
    const reading = tree.skills.find((skill) => skill.name === 'Critical Reading');
    const writing = tree.skills.find((skill) => skill.name === 'Paper Structuring');
    assert.ok(academic && reading && writing);
    running = await call(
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
      undefined,
      201,
    );
    await page.goto(origin + '/skills');
    await node(academic.id).waitFor();
    const lastCategory = page.locator('.branch-toggle').last();
    await lastCategory.click();
    await select(academic);
    assert.equal(await drawer.getAttribute('aria-modal'), null);
    assert.equal(await page.locator('pq-skill-detail').count(), 1);
    await tab('Activities').click();
    await linkTask(a, 'Read evidence A');
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    await select(reading);
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    await linkTask(b, 'Read evidence B');
    await select(writing);
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    const scrollBefore = await page.locator('.skill-workspace').evaluate((el) => el.scrollTop);
    await drawer.getByRole('button', { name: 'Expand details', exact: true }).click();
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    const expandedBox = await drawer.boundingBox();
    const contentBox = await page.locator('main .content').boundingBox();
    assert.ok(Math.abs(expandedBox.x - contentBox.x) < 2);
    assert.ok(Math.abs(expandedBox.width - contentBox.width) < 2);
    await drawer.getByRole('button', { name: 'Link activity', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Link activity', exact: true })
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await drawer
      .getByRole('button', { name: 'Link activity', exact: true })
      .locator(':scope:focus')
      .waitFor();
    await drawer.getByRole('button', { name: 'Collapse details', exact: true }).click();
    assert.equal(
      await page.locator('.skill-workspace').evaluate((el) => el.scrollTop),
      scrollBefore,
    );
    await drawer.getByRole('button', { name: 'Close skill details', exact: true }).click();
    await drawer.waitFor({ state: 'hidden' });
    await node(writing.id).locator(':scope:focus').waitFor();
    assert.equal(
      await node(writing.id).evaluate((el) => el === el.ownerDocument.activeElement),
      true,
    );
    assert.equal(
      await page.locator('.branch-toggle').last().getAttribute('aria-expanded'),
      'false',
    );
    await select(writing);
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    pass(
      'Primary workflow: Academic Search → link weekly task → Critical Reading → link another week → Paper Structuring, preserving Activities, width, category state and return focus',
    );

    let reads = 0;
    const observe = (request) => {
      if (request.method() === 'GET' && /\/api\/research-skills(?:\?|$)/.test(request.url()))
        reads++;
    };
    page.on('request', observe);
    const before = writes.length;
    await tab('Overview').focus();
    await page.keyboard.press('End');
    await drawer.getByRole('tab', { name: 'History', exact: true, selected: true }).waitFor();
    assert.equal(await tab('History').getAttribute('aria-selected'), 'true');
    await tab('History').locator(':scope:focus').waitFor();
    await page.keyboard.press('ArrowRight');
    await drawer.getByRole('tab', { name: 'Overview', exact: true, selected: true }).waitFor();
    assert.equal(await tab('Overview').getAttribute('aria-selected'), 'true');
    await tab('Activities').click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await node(academic.id).click();
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: 'Tree view', exact: true }).click();
    await page.evaluate(
      (ids) => ids.forEach((id) => document.getElementById('skill-node-' + id).click()),
      [academic.id, reading.id, writing.id],
    );
    await drawer.getByRole('heading', { name: writing.name, exact: true }).waitFor();
    assert.equal(reads, 0);
    assert.equal(writes.length, before);
    pass(
      'Tree/list share selection, tabs support arrow/Home/End keys, and rapid switching/expansion makes no detail requests or writes',
    );

    await tab('Overview').click();
    await drawer.getByRole('button', { name: 'Edit skill', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit skill', exact: true });
    await editor.getByLabel('Skill description', { exact: true }).fill('Unsaved drawer draft');
    await node(reading.id).evaluate((el) => el.click());
    assert.equal(await drawer.locator('h2').textContent(), writing.name);
    page.once('dialog', (dialog) => dialog.dismiss());
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(
      await editor.getByLabel('Skill description', { exact: true }).inputValue(),
      'Unsaved drawer draft',
    );
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.keyboard.press('Escape');
    assert.equal(await editor.isVisible(), true);
    assert.equal(await drawer.isVisible(), true);
    const preventedNavigation = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
    await page
      .locator('.sidebar a[href="/goals"]')
      .evaluate((el) =>
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
      );
    await preventedNavigation;
    assert.equal(new URL(page.url()).pathname, '/skills');
    page.once('dialog', (dialog) => dialog.accept());
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
    await editor.waitFor({ state: 'hidden' });
    await drawer
      .getByRole('button', { name: 'Edit skill', exact: true })
      .locator(':scope:focus')
      .waitFor();
    await drawer.focus();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    pass(
      'Dirty Cancel, Escape and route navigation retain the draft; modal selection is frozen and Escape closes only its active layer with focus restoration',
    );

    await select(academic);
    await tab('Activities').click();
    const concurrent = await call('/research-skills/' + academic.id);
    await call(
      '/research-skills/' + academic.id,
      'PATCH',
      { description: 'Concurrent drawer edit' },
      concurrent.editVersion,
    );
    await drawer.getByLabel(/^Target proficiency/).selectOption('2');
    await drawer.getByRole('alert', { name: 'Unsaved conflicting draft', exact: true }).waitFor();
    page.once('dialog', (dialog) => dialog.dismiss());
    await node(reading.id).click();
    assert.equal(await drawer.locator('h2').textContent(), academic.name);
    page.once('dialog', (dialog) => dialog.dismiss());
    await drawer.getByRole('button', { name: 'Close skill details', exact: true }).click();
    assert.equal(await drawer.isVisible(), true);
    await drawer.getByRole('button', { name: 'Inspect latest record', exact: true }).click();
    await drawer.getByText('Latest saved record', { exact: true }).waitFor();
    page.once('dialog', (dialog) => dialog.accept());
    await node(reading.id).click();
    await drawer.getByRole('heading', { name: reading.name, exact: true }).waitFor();
    await drawer.getByRole('button', { name: 'Close skill details', exact: true }).click();
    await drawer.waitFor({ state: 'hidden' });
    pass(
      'Inline stale drafts remain attached to their skill until explicit discard; latest-record inspection remains available',
    );

    const example = require('../../docs/contracts/weekly-plan.v1.example.json');
    const longPlan = await call(
      '/weekly-plans/import/confirm',
      'POST',
      {
        ...structuredClone(example),
        weekId: '2099-01-04',
        startDate: '2099-01-04',
        endDate: '2099-01-10',
        tasks: Array.from({ length: 24 }, (_, index) => ({
          ...example.tasks[0],
          id: 'drawer-' + index,
          date: '2099-01-04',
          title: (
            'Long research activity ' +
            index +
            ' / ' +
            'supporting context '.repeat(7)
          ).slice(0, 160),
        })),
      },
      undefined,
      201,
    );
    let skill = await call('/research-skills/' + academic.id);
    const links = skill.associations.map(
      ({ sourceType, sourceId, targetLevel, checkpointIdentity }) => ({
        sourceType,
        sourceId,
        targetLevel,
        ...(checkpointIdentity ? { checkpointIdentity } : {}),
      }),
    );
    await call(
      '/research-skills/' + academic.id,
      'PATCH',
      {
        associations: [
          ...links,
          ...longPlan.tasks.map((task) => ({
            sourceType: 'weekly_task',
            sourceId: longPlan.weekId + ':' + task.id,
            targetLevel: 2,
          })),
        ],
      },
      skill.editVersion,
    );
    for (let index = 0; index < 5; index++) {
      skill = await call('/research-skills/' + academic.id);
      await call(
        '/research-skills/' + academic.id + '/evidence',
        'POST',
        {
          title: 'Drawer supporting note ' + index,
          type: 'note',
          description: 'Evidence and interpretation. '.repeat(35),
          url: null,
        },
        skill.editVersion,
        201,
      );
    }
    await page.getByRole('button', { name: 'Refresh skills', exact: true }).click();
    await select(academic);
    await tab('Activities').click();
    const body = drawer.locator('.drawer-body');
    const heading = drawer.locator('.drawer-heading');
    const y = (await heading.boundingBox()).y;
    const treeTop = await page.locator('.skill-workspace').evaluate((el) => el.scrollTop);
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    assert.equal((await heading.boundingBox()).y, y);
    assert.equal(await page.locator('.skill-workspace').evaluate((el) => el.scrollTop), treeTop);
    const savedTop = await body.evaluate((el) => el.scrollTop);
    await tab('Evidence').click();
    await tab('Activities').click();
    await page.waitForFunction(
      (top) => Math.abs(document.querySelector('.drawer-body').scrollTop - top) < 2,
      savedTop,
      { timeout: 5000 },
    );
    assert.equal(await drawer.locator('.association').count(), 25);
    pass(
      'Long activity lists scroll independently under persistent heading/tabs; per-tab scroll and evidence remain available',
    );

    const category = tree.categories.find((item) => item.id === academic.categoryId);
    const categoryBody = {
      name: category.name,
      description: category.description,
      icon: category.icon,
      color: category.color,
      sortOrder: category.sortOrder,
    };
    const longName = ('Academic Search ' + 'methodology '.repeat(12)).slice(0, 160);
    const academicBody = {
      name: academic.name,
      description: academic.description,
      categoryId: academic.categoryId,
      sortOrder: academic.sortOrder,
      prerequisiteIds: academic.prerequisiteIds,
    };
    const longCategory = await call(
      '/research-skills/categories/' + category.id,
      'PATCH',
      { ...categoryBody, name: (category.name + ' research context '.repeat(10)).slice(0, 160) },
      category.editVersion,
    );
    const currentAcademic = await call('/research-skills/' + academic.id);
    await call(
      '/research-skills/' + academic.id,
      'PATCH',
      { ...academicBody, name: longName },
      currentAcademic.editVersion,
    );
    await page.getByRole('button', { name: 'Refresh skills', exact: true }).click();
    await drawer.getByRole('heading', { name: longName, exact: true }).waitFor();
    const artifacts = path.resolve(
      __dirname,
      '../../../phd-quest-frontend/.artifacts/skill-drawer',
    );
    fs.mkdirSync(artifacts, { recursive: true });
    for (const [width, height] of [
      [1920, 1080],
      [1440, 900],
      [1366, 768],
      [1024, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        const toggle = page.getByRole('button', { name: `Switch to ${theme} theme`, exact: true });
        if (await toggle.count()) await toggle.click();
        const box = await drawer.boundingBox(),
          header = await page.locator('.topbar').boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.x + box.width <= width + 1 &&
            box.y >= header.y + header.height - 1 &&
            box.y + box.height <= height + 1,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        );
        assert.equal((await call('/focus-sessions/current')).sessionId, running.sessionId);
        assert.equal((await call('/focus-sessions/current')).state, 'running');
        if ((width === 1440 && theme === 'dark') || (width === 390 && theme === 'light'))
          await page.screenshot({ path: path.join(artifacts, `${width}-${theme}.png`) });
      }
    }
    await drawer.getByRole('button', { name: 'Link activity', exact: true }).click();
    const mobileLink = page.getByRole('dialog', { name: 'Link activity', exact: true });
    const mobileBox = await mobileLink.boundingBox();
    assert.ok(mobileBox.x >= 0 && mobileBox.x + mobileBox.width <= 391);
    assert.ok(mobileBox.y >= 0 && mobileBox.y + mobileBox.height <= 845);
    await mobileLink.getByRole('button', { name: 'Cancel', exact: true }).click();
    await mobileLink.waitFor({ state: 'hidden' });
    assert.equal(await tab('Activities').getAttribute('aria-selected'), 'true');
    await drawer.getByRole('button', { name: 'Close skill details', exact: true }).click();
    await drawer.waitFor({ state: 'hidden' });
    const renamed = await call('/research-skills/' + academic.id);
    await call('/research-skills/' + academic.id, 'PATCH', academicBody, renamed.editVersion);
    await call(
      '/research-skills/categories/' + category.id,
      'PATCH',
      categoryBody,
      longCategory.editVersion,
    );
    await page.getByRole('button', { name: 'Refresh skills', exact: true }).click();
    await page.getByLabel('Search skills', { exact: true }).fill('Academic');
    await select(academic);
    await tab('Evidence').click();
    await drawer.getByRole('button', { name: 'Close skill details', exact: true }).click();
    assert.equal(await page.getByLabel('Search skills', { exact: true }).inputValue(), 'Academic');
    await select(academic);
    assert.equal(await tab('Evidence').getAttribute('aria-selected'), 'true');
    pass(
      'Five desktop/tablet/mobile sizes and both themes preserve header, non-modal panel, filters, remembered tabs and one running manual timer without overflow',
    );
    const latest = await call('/research-skills/' + academic.id);
    assert.equal(latest.proficiency, 0);
    assert.equal(latest.proficiencyHistory.length, 0);
    assert.deepEqual(errors, []);
  } catch (error) {
    const artifacts = path.resolve(
      __dirname,
      '../../../phd-quest-frontend/.artifacts/skill-drawer',
    );
    fs.mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => {});
    console.log(
      'Drawer focus',
      await page.evaluate(() => document.activeElement?.id).catch(() => 'unavailable'),
    );
    throw error;
  } finally {
    if (running) {
      const active = await call('/focus-sessions/current');
      if (active?.sessionId === running.sessionId)
        await call(
          '/focus-sessions/' + active.sessionId + '/stop',
          'POST',
          {},
          active.editVersion,
          201,
        );
    }
    await context.close();
  }
};

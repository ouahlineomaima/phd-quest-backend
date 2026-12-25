// Real saves/reloads against a fresh owned database and the existing frontend build.
/* global document, innerWidth */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { createServer } = require('node:http');
const { coreHarness } = require('./helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
async function main() {
  const keepAcceptance = process.env.PHDQ_KEEP_ROADMAP_ACCEPTANCE === '1',
    acceptanceOnly = process.env.PHDQ_ROADMAP_ACCEPTANCE_ONLY === '1',
    frontendPort = Number(process.env.PHDQ_ROADMAP_ACCEPTANCE_PORT ?? 0);
  assert.ok(!acceptanceOnly || keepAcceptance, 'Acceptance-only mode must retain its fixture');
  assert.ok(
    Number.isInteger(frontendPort) &&
      (frontendPort === 0 || (frontendPort >= 1024 && frontendPort <= 65535)),
    'An unprivileged loopback port is required',
  );
  const dist = path.resolve('../phd-quest-frontend/dist/phd-quest/browser');
  let h, browser;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const headers = { ...req.headers };
        for (const name of ['host', 'connection', 'content-length', 'accept-encoding'])
          delete headers[name];
        const reply = await fetch(h.base + url.pathname + url.search, {
          method: req.method,
          headers,
          redirect: 'manual',
          ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
        });
        res.statusCode = reply.status;
        for (const [name, value] of reply.headers)
          if (
            !['set-cookie', 'content-encoding', 'transfer-encoding', 'content-length'].includes(
              name,
            )
          )
            res.setHeader(name, value);
        if (reply.headers.getSetCookie().length)
          res.setHeader('set-cookie', reply.headers.getSetCookie());
        res.end(Buffer.from(await reply.arrayBuffer()));
        return;
      }
      let file = path.resolve(dist, '.' + url.pathname);
      if (!file.startsWith(dist + path.sep)) file = path.join(dist, 'index.html');
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory())
        file = path.join(dist, 'index.html');
      res.setHeader(
        'content-type',
        {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.json': 'application/json',
        }[path.extname(file)] ?? 'application/octet-stream',
      );
      res.end(fs.readFileSync(file));
    } catch {
      res.statusCode = 500;
      res.end('Isolated test proxy error');
    }
  });
  await new Promise((resolve) => server.listen(frontendPort, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const checks = [],
    output = path.resolve('.artifacts/roadmap-level-management/browser');
  fs.mkdirSync(output, { recursive: true });
  async function retainAcceptance() {
    const guide = path.resolve('.artifacts/roadmap-level-management/ACCEPTANCE.private.md');
    fs.writeFileSync(
      guide,
      '# Isolated roadmap acceptance\n\nSynthetic data only. Existing application runtimes/databases are unchanged.\n\nApplication: ' +
        origin +
        '/app/roadmap\nBackend: ' +
        h.base +
        '/api/health\nLogin: level-browser@example.test\nPassword: ' +
        PASSWORD +
        '\n\nHistorical Level 1 is editable, with a later level current. Use the checklist in docs/roadmap-level-management/IMPLEMENTATION.md. This owned fixture is temporary; do not enter real research.\n',
      { mode: 0o600 },
    );
    console.log(JSON.stringify({ acceptanceReady: origin + '/app/roadmap', privateGuide: guide }));
    await new Promise((resolve) => process.once('SIGINT', resolve));
  }
  try {
    h = await coreHarness(false, undefined, { AUTH_PUBLIC_ORIGIN: origin });
    // Retained manual environments need advancing time: a frozen test clock issues
    // already-expired flow cookies after ten minutes, which browsers correctly reject.
    if (keepAcceptance) h.clock.now = () => new Date();
    const actor = await h.actor('level-browser@example.test');
    await h
      .get(
        'modules/research-initialization/business/services/research-initialization.service',
        'ResearchInitializationService',
      )
      .initialize(actor.context);
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const view = () => manager.structure(actor.context),
      cmd = async (command) =>
        manager.execute({ revision: (await view()).revision, command }, actor.context);
    for (let n = 0; n < 2; n++) {
      const row = (await view()).levels.find((row) => row.status === 'current');
      await cmd({
        type: 'validate-checkpoint',
        levelId: row.id,
        checkpointIdentity: row.checkpoints[0].checkpointIdentity,
        completed: true,
      });
      await cmd({ type: 'complete-level', levelId: row.id, confirm: true });
    }
    const target = (await view()).levels.find((row) => row.displayNumber === 1),
      currentId = (await view()).levels.find((row) => row.status === 'current').id;
    const goals = h.get('modules/goals/business/services/goals.service', 'GoalsService');
    const goal = await goals.create(
      { title: 'Preserved browser goal', type: 'research' },
      undefined,
      actor.context,
    );
    await cmd({
      type: 'link-goals',
      levelId: target.id,
      checkpointIdentity: target.checkpoints[0].checkpointIdentity,
      goalIds: [goal.id],
    });
    if (process.env.PHDQ_ROADMAP_DIRECT_ACTIONS === '1') {
      await require('../../../phd-quest-frontend/test/design-system/roadmap-checkpoint-actions.browser.cjs')(
        { origin, target, currentId },
      );
      return;
    }
    if (acceptanceOnly) {
      await retainAcceptance();
      return;
    }
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } }),
      page = await context.newPage();
    page.setDefaultTimeout(12000);
    let deletionConfirmations = 0;
    const errors = [];
    page.on('dialog', async (dialog) => {
      if (dialog.message().startsWith('Delete ')) deletionConfirmations++;
      await dialog.accept();
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin + '/login');
    await page.getByLabel('Email address', { exact: true }).fill('level-browser@example.test');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/app/**');
    await page.goto(origin + '/app/roadmap');
    const drawer = page.locator('dialog.chapter-drawer[open]');
    const open = async () => {
      await page
        .getByRole('button', { name: 'Open level 1: ' + target.title, exact: true })
        .click();
      await drawer.waitFor();
    };
    const mutate = async (button, status = 201, suffix = '/api/roadmap/commands') => {
      const reply = page.waitForResponse(
        (response) => response.url().endsWith(suffix) && response.request().method() === 'POST',
      );
      await button.click();
      assert.equal((await reply).status(), status);
    };
    await open();
    await drawer.getByRole('button', { name: 'Edit level', exact: true }).click();
    await drawer.locator('[name="outcome-0"]').fill('First updated');
    await drawer.getByRole('button', { name: 'Add outcome', exact: true }).click();
    await drawer.locator('[name="outcome-1"]').fill('Second outcome');
    await drawer.getByRole('button', { name: 'Move outcome 2 up', exact: true }).press('Enter');
    await mutate(drawer.getByRole('button', { name: 'Save changes', exact: true }));
    assert.deepEqual((await view()).levels.find((row) => row.id === target.id).objectives, [
      'Second outcome',
      'First updated',
    ]);
    await page.reload();
    await open();
    await drawer.getByRole('button', { name: 'Edit level', exact: true }).click();
    await drawer.locator('[name="outcome-0"]').fill('Cancelled outcome');
    await drawer.getByRole('button', { name: 'Cancel editing', exact: true }).click();
    assert.equal(
      (await view()).levels.find((row) => row.id === target.id).objectives[0],
      'Second outcome',
    );
    checks.push('outcome edit/reorder/save/reload/cancel');
    await drawer.getByRole('tab', { name: 'Checkpoints', exact: true }).click();
    await drawer.getByRole('button', { name: 'Edit checkpoint', exact: true }).first().click();
    assert.equal(
      await drawer
        .getByRole('button', { name: 'Delete checkpoint', exact: true })
        .first()
        .isDisabled(),
      true,
    );
    await drawer.getByRole('button', { name: 'Add checkpoint', exact: true }).click();
    await drawer.locator('[name="checkpoint-title-1"]').fill('Browser optional');
    await drawer.getByRole('switch', { name: 'Required checkpoint', exact: true }).nth(1).click();
    await drawer.getByRole('button', { name: 'Add checkpoint', exact: true }).click();
    await drawer.locator('[name="checkpoint-title-2"]').fill('Browser required');
    await drawer.getByRole('button', { name: 'Move checkpoint 3 up', exact: true }).press('Enter');
    await mutate(drawer.getByRole('button', { name: 'Save changes', exact: true }));
    let saved = (await view()).levels.find((row) => row.id === target.id);
    assert.equal(saved.needsRevalidation, true);
    assert.equal(saved.checkpoints[1].title, 'Browser required');
    assert.equal(saved.checkpoints[0].id, target.checkpoints[0].id);
    await page.reload();
    await open();
    await drawer.getByRole('tab', { name: 'Checkpoints', exact: true }).click();
    const required = saved.checkpoints.find((cp) => cp.title === 'Browser required');
    const card = drawer.locator('[data-checkpoint-id="' + required.id + '"]');
    await card.locator('summary').first().click();
    await mutate(card.getByRole('button', { name: 'Validate checkpoint', exact: true }));
    await mutate(drawer.getByRole('button', { name: 'Revalidate level', exact: true }));
    assert.equal((await view()).levels.find((row) => row.status === 'current').id, currentId);
    checks.push('checkpoint CRUD/reorder/reload and historical revalidation');
    const original = drawer.locator('[data-checkpoint-id="' + target.checkpoints[0].id + '"]');
    await original.locator('summary').first().click();
    await mutate(original.getByRole('button', { name: 'Undo validation', exact: true }));
    await drawer.getByRole('button', { name: 'Edit checkpoint', exact: true }).first().click();
    await drawer.getByRole('button', { name: 'Delete checkpoint', exact: true }).first().click();
    await mutate(
      drawer.getByRole('button', { name: 'Save changes', exact: true }),
      201,
      '/api/roadmap/commands/confirm',
    );
    assert.equal(deletionConfirmations, 1);
    assert.equal(
      (await goals.list({}, undefined, undefined, actor.context)).some(
        (value) => value.id === goal.id,
      ),
      true,
    );
    assert.equal((await view()).levels.find((row) => row.id === target.id).needsRevalidation, true);
    await mutate(drawer.getByRole('button', { name: 'Revalidate level', exact: true }));
    checks.push(
      'explicit invalidation, single deletion confirmation, preserved goal, sticky review',
    );
    await drawer.getByRole('button', { name: 'Edit checkpoint', exact: true }).first().click();
    await drawer.locator('[name="checkpoint-title-0"]').fill('Retained stale draft');
    saved = (await view()).levels.find((row) => row.id === target.id);
    await cmd({
      type: 'edit-level',
      levelId: saved.id,
      title: saved.title,
      description: saved.description + ' changed elsewhere',
    });
    await mutate(drawer.getByRole('button', { name: 'Save changes', exact: true }), 409);
    assert.equal(
      await drawer.locator('[name="checkpoint-title-0"]').inputValue(),
      'Retained stale draft',
    );
    await page.screenshot({ path: path.join(output, 'dark-desktop.png') });
    await drawer.getByRole('button', { name: 'Cancel editing', exact: true }).click();
    checks.push('stale save retains draft; cancel preserves persisted checkpoint');
    for (let i = 0; i < 6; i++) {
      await page
        .getByRole('button', { name: 'Dismiss notification', exact: true })
        .evaluateAll((buttons) => buttons.forEach((button) => button.click()));
      await page.waitForTimeout(30);
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.setViewportSize({ width: 390, height: 844 });
    await drawer.getByRole('tab', { name: 'Overview', exact: true }).click();
    await drawer.getByRole('button', { name: 'Edit level', exact: true }).click();
    await drawer.locator('[name="outcome-0"]').waitFor({ state: 'visible' });
    assert.ok(await drawer.locator('[name="outcome-0"]').isVisible());
    assert.ok(await drawer.getByRole('button', { name: 'Save changes', exact: true }).isVisible());
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
    );
    await page.screenshot({ path: path.join(output, 'light-mobile.png') });
    checks.push('dark desktop / light mobile, fixed footer and no horizontal overflow');
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(output, 'results.json'),
      JSON.stringify({ checks, pageErrors: errors.length, realPersistence: true }, null, 2),
    );
    console.log(JSON.stringify({ checks, screenshots: output }, null, 2));
    if (keepAcceptance) {
      await browser.close();
      browser = null;
      await retainAcceptance();
    }
  } finally {
    await browser?.close();
    await h?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

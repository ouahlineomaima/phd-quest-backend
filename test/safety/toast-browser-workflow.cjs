const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async ({ page: original, origin, pass }) => {
  const context = await original
    .context()
    .browser()
    .newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [],
    writes = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } }),
  );
  await page.route('**/api/**', (route) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.continue();
    writes.push(route.request().url());
    return route.abort();
  });
  const stack = page.locator('.toast-stack');
  const dismissAll = async () => {
    while (await stack.getByRole('button', { name: 'Dismiss notification', exact: true }).count()) {
      const count = await stack.locator('.toast').count();
      await stack
        .getByRole('button', { name: 'Dismiss notification', exact: true })
        .first()
        .click();
      await page.waitForFunction(
        (previous) => document.querySelectorAll('.toast-stack .toast').length < previous,
        count,
      );
    }
    await stack.waitFor({ state: 'hidden' });
  };
  const fits = async () => {
    const box = await stack.boundingBox(),
      viewport = page.viewportSize();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1);
    assert.ok(Math.abs(box.x + box.width - (viewport.width - 16)) < 2);
    assert.ok(box.y + box.height <= viewport.height + 1);
  };
  try {
    await page.goto(origin + '/help');
    await page.getByRole('button', { name: 'Copy setup commands', exact: true }).click();
    await stack.getByRole('status').filter({ hasText: 'Setup commands copied.' }).waitFor();
    assert.equal(await page.locator('pq-toasts').count(), 1);
    await fits();
    await dismissAll();
    await page.getByRole('button', { name: 'Copy setup commands', exact: true }).click();
    await stack.getByRole('status').filter({ hasText: 'Setup commands copied.' }).waitFor();
    assert.equal(await stack.locator('.toast').count(), 1);
    await dismissAll();
    assert.equal(await stack.isVisible(), false);
    pass(
      'One top-right host handles success notifications, repeated commands and explicit dismissal without recreating dismissed messages',
    );

    await page.goto(origin + '/settings');
    await page.locator('input[type=file]').setInputFiles({
      name: 'invalid-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{'),
    });
    const dialog = page.getByRole('dialog', { name: 'Restore saved progress', exact: true });
    await dialog.locator('.toast-stack .toast[data-tone=error]').waitFor();
    await fits();
    await dialog.getByRole('button', { name: 'Dismiss notification', exact: true }).click();
    await stack.waitFor({ state: 'hidden' });
    assert.equal(await stack.isVisible(), false);
    assert.equal(await dialog.isVisible(), true);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    pass(
      'Error toast stays above a native dialog, is dismissible by its controls and leaves the draft and dialog open',
    );

    for (const [width, height] of [
      [1440, 900],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['dark', 'light']) {
        await page.goto(origin + '/help');
        await page
          .locator('html')
          .evaluate((el, value) => el.setAttribute('data-theme', value), theme);
        await page.getByRole('button', { name: 'Copy setup commands', exact: true }).click();
        await stack.locator('.toast').waitFor();
        await fits();
        if ((width === 1440 && theme === 'dark') || (width === 390 && theme === 'light')) {
          const artifacts = path.resolve(
            __dirname,
            '../../../phd-quest-frontend/.artifacts/toasts',
          );
          fs.mkdirSync(artifacts, { recursive: true });
          await page.screenshot({
            path: path.join(artifacts, `${width}-${theme}.png`),
            animations: 'disabled',
          });
        }
        await dismissAll();
      }
    }
    pass(
      'Central toast placement fits desktop and mobile viewports in both themes without shifting page content',
    );

    await page.clock.install();
    await page.goto(origin + '/help');
    await page.getByRole('button', { name: 'Copy setup commands', exact: true }).click();
    await stack.locator('.toast').waitFor();
    await stack.getByRole('button', { name: 'Dismiss notification', exact: true }).focus();
    await page.clock.fastForward(20000);
    assert.equal(await stack.isVisible(), true);
    await page.getByRole('button', { name: 'Copy setup commands', exact: true }).focus();
    await page.mouse.move(0, 800);
    await page.clock.fastForward(7000);
    await stack.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    pass(
      'Toast timers pause for keyboard focus and resume after leaving; notification checks issue no API mutations',
    );
  } finally {
    await context.close();
  }
};

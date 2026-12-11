const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MongoClient } = require('mongoose').mongo;
const { launchBrowser } = require('../safety/browser.cjs');
const {
  configuration,
  URI,
  directory,
  ownedDatabase,
} = require('../../scripts/ux-demo/config.cjs');

async function main() {
  const config = configuration();
  const mongo = await new MongoClient(URI).connect();
  try {
    await ownedDatabase(mongo, config);
  } finally {
    await mongo.close();
  }
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  try {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return url.origin === 'http://localhost:4200'
        ? route.continue()
        : route.abort('blockedbyclient');
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://localhost:4200/login');
    await page.getByLabel('Email address', { exact: true }).fill(config.email);
    await page.getByLabel('Password', { exact: true }).fill(config.password);
    await page.getByRole('button', { name: /^Sign in/ }).click();
    await page.waitForURL('**/app/dashboard', { timeout: 30000 });
    const pages = [
      'dashboard',
      'weekly-plan',
      'goals',
      'roadmap',
      'skills',
      'supervisor-meetings',
      'focus',
      'achievements',
      'settings',
      'help',
      'account',
    ];
    for (const route of pages) {
      const response = await page.goto('http://localhost:4200/app/' + route);
      assert.equal(response.status(), 200);
      await page.locator('main h1').waitFor();
      assert.ok(!page.url().includes('/login'), route + ' remains authenticated');
    }
    for (const [theme, width] of [
      ['dark', 1440],
      ['light', 390],
    ]) {
      await page.setViewportSize({ width, height: 960 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        localStorage.setItem('phd-quest-theme', theme);
      }, theme);
      await page.goto('http://localhost:4200/app/dashboard');
      await page.locator('main h1').waitFor();
      await page.screenshot({
        path: path.join(directory, `dashboard-${theme}-${width}.png`),
        fullPage: true,
      });
    }
    const result = await page.evaluate(async () => {
      const response = await fetch('/api/auth/me');
      return { status: response.status, body: await response.json() };
    });
    assert.equal(result.status, 200);
    assert.equal(errors.length, 0, errors.join('\n'));
    fs.writeFileSync(
      path.join(directory, 'browser-smoke.json'),
      JSON.stringify(
        {
          verifiedAt: new Date().toISOString(),
          authentication: 'PASS',
          pages,
          representativeViewports: [1440, 390],
          themes: ['dark', 'light'],
          uncaughtErrors: errors,
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS: normal browser login, 11 authenticated screens, desktop/mobile availability and both themes.',
    );
  } finally {
    await context.close();
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

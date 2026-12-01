const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { runtime } = require('./runtime.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
const { hash } = require('../../scripts/research-migration/common.cjs');

test(
  'Stage F: actual production Angular workflows with migrated data and synthetic authentication',
  { timeout: 240000 },
  async (t) => {
    const root = fs.realpathSync(
      path.resolve(__dirname, '../../../phd-quest-frontend-auth-stage-e/dist/phd-quest/browser'),
    );
    assert.ok(
      fs.existsSync(path.join(root, 'index.html')),
      'Build the authenticated Angular worktree first',
    );
    let backend;
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) {
        if (!backend) {
          response.writeHead(503).end();
          return;
        }
        const proxy = http.request(
          new URL(request.url, backend),
          { method: request.method, headers: request.headers },
          (upstream) => {
            response.writeHead(upstream.statusCode, upstream.headers);
            upstream.pipe(response);
          },
        );
        proxy.on('error', () => response.writeHead(502).end());
        request.pipe(proxy);
        return;
      }
      let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
        file = path.join(root, 'index.html');
      const type =
        {
          '.html': 'text/html',
          '.js': 'application/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.woff2': 'font/woff2',
          '.png': 'image/png',
        }[path.extname(file)] ?? 'application/octet-stream';
      response.writeHead(200, { 'Content-Type': type });
      fs.createReadStream(file).pipe(response);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    });
    const origin = 'http://127.0.0.1:' + server.address().port,
      h = await runtime(t, origin);
    backend = h.base;
    assert.ok(!['3000', '3100', '4200', '4300'].includes(new URL(backend).port));
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    t.after(() => context.close());
    context.setDefaultTimeout(15000);
    let providerAttempts = 0;
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        if (['accounts.google.com', 'api.resend.com'].includes(url.hostname)) providerAttempts++;
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', () => errors.push('browser-runtime-error'));
    await t.test(
      'synthetic owner signs in to the migrated journey, without onboarding or live providers',
      async () => {
        await page.goto(origin + '/login');
        await page.getByLabel('Email address', { exact: true }).fill(h.owner.email);
        await page.getByLabel('Password', { exact: true }).fill(h.PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await page.locator('pq-shell main h1').waitFor();
        assert.ok(page.url().includes('/app/'));
        assert.ok(!page.url().includes('/setup'));
      },
    );
    for (const width of [1440, 390])
      await t.test(
        'migrated research pages render at ' + width + 'px with real isolated API reads',
        async () => {
          await page.setViewportSize({ width, height: 950 });
          for (const route of [
            'dashboard',
            'weekly-plan',
            'goals',
            'roadmap',
            'skills',
            'supervisor-meetings',
            'focus',
            'achievements',
          ]) {
            const response = await page.goto(origin + '/app/' + route, {
              waitUntil: 'networkidle',
            });
            assert.equal(response.status(), 200);
            await page.locator('pq-shell main h1').waitFor();
            assert.ok((await page.locator('pq-shell main').innerText()).trim().length > 20);
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth + 2,
            );
            assert.equal(overflow, false, 'No horizontal overflow on ' + route);
          }
          await page.screenshot({
            path: path.join(h.root, h.proof.runId + '-angular-' + width + '.private.png'),
            fullPage: true,
          });
        },
      );
    await t.test(
      'actual weekly-plan task controls reopen and recomplete migrated history without duplicate XP',
      async () => {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto(origin + '/app/weekly-plan', { waitUntil: 'networkidle' });
        const plan = h.source.weekly_plans.find((p) =>
            p.tasks.some((t) => t.status === 'completed'),
          ),
          task = plan.tasks.find((t) => t.status === 'completed');
        const browse = page.getByLabel('Browse a week by date');
        await browse.fill(task.date);
        await browse.dispatchEvent('change');
        const taskCard = page
          .locator('pq-plan-task')
          .filter({ has: page.getByRole('heading', { name: task.title, exact: true }) });
        await taskCard.getByRole('button', { name: 'Reopen task', exact: true }).waitFor();
        const ledgerBefore = hash(
          await h.db
            .collection('xp_transactions')
            .find({ workspaceId: h.owner.membership.workspaceId })
            .sort({ _id: 1 })
            .toArray(),
        );
        await taskCard.getByRole('button', { name: 'Reopen task', exact: true }).click();
        await taskCard.getByRole('button', { name: 'Complete task', exact: true }).waitFor();
        await taskCard.getByRole('button', { name: 'Complete task', exact: true }).click();
        await taskCard.getByRole('button', { name: 'Reopen task', exact: true }).waitFor();
        assert.equal(
          hash(
            await h.db
              .collection('xp_transactions')
              .find({ workspaceId: h.owner.membership.workspaceId })
              .sort({ _id: 1 })
              .toArray(),
          ),
          ledgerBefore,
        );
      },
    );
    await t.test(
      'logout and synthetic second-user login clear migrated research and isolate workspace state',
      async () => {
        await page.getByRole('button', { name: 'Open account menu' }).click();
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
        await page.getByLabel('Email address', { exact: true }).fill(h.other.email);
        await page.getByLabel('Password', { exact: true }).fill(h.PASSWORD);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await page.waitForURL('**/app/setup');
        assert.ok(page.url().endsWith('/app/setup'));
        assert.equal(
          await h.db
            .collection('weekly_plans')
            .countDocuments({ workspaceId: h.other.membership.workspaceId }),
          0,
        );
        assert.equal(errors.length, 0);
        assert.equal(
          providerAttempts,
          0,
          'Synthetic workflows must never attempt live Google or Resend calls',
        );
      },
    );
  },
);

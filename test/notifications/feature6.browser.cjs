/* global window, document, PushManager, Event */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http');
const { randomUUID, randomBytes, createECDH } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
const {
  insertResearchNotice,
} = require('../../dist-auth/modules/notifications/business/services/research-notifications');
const {
  noticeKey,
} = require('../../dist-auth/modules/notifications/business/services/notification-policy');
const remaining = process.argv.includes('--remaining');
const reminderReview = process.argv.includes('--reminders');
const restoreOnly = process.argv.includes('--restore-only');
const keep = process.argv.includes('--keep'),
  origin = reminderReview ? 'http://127.0.0.1:4311' : 'http://127.0.0.1:4310';
const runId = randomUUID(),
  out = path.resolve('.artifacts/feature-6-notifications/acceptance-' + runId.slice(0, 8));
fs.mkdirSync(out, { recursive: true });
const record = (name, value) =>
  fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
async function main() {
  let h, browser, workerTimer, activePage;
  const checks = [],
    requests = [],
    errors = [],
    responses = [];
  const root = fs.realpathSync(path.resolve('../phd-quest-frontend/dist/phd-quest/browser'));
  assert.ok(
    fs.existsSync(path.join(root, 'index.html')),
    'A successful frontend build is required.',
  );
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, origin);
    if (url.pathname.startsWith('/api/')) {
      if (!h) {
        response.writeHead(503).end();
        return;
      }
      const proxy = http.request(
        new URL(request.url, h.base),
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
    let file;
    try {
      file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    } catch {
      response.writeHead(400).end();
      return;
    }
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
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(response);
  });
  const close = async () => {
    clearInterval(workerTimer);
    await browser?.close();
    browser = null;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await h?.close();
  };
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(Number(new URL(origin).port), '127.0.0.1', resolve);
    });
    h = await coreHarness(false, undefined, { AUTH_PUBLIC_ORIGIN: origin });
    h.clock.now = () => new Date();
    const a = await h.actor('feature6-owner@example.test'),
      b = await h.actor('feature6-other@example.test');
    for (const actor of [a, b]) {
      const r = await actor.client.request('/research/initialization/empty', {});
      assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
    }
    const settings = h.get('auth/auth-settings', 'AuthSettings');
    const webpush = await import('web-push'),
      keys = webpush.generateVAPIDKeys();
    Object.assign(settings.value.notifications, {
      pushEnabled: true,
      vapidPublicKey: keys.publicKey,
      vapidPrivateKey: keys.privateKey,
      vapidSubject: 'mailto:synthetic@example.test',
    });
    const push = h.get(
      'modules/notifications/business/services/push-delivery.service',
      'PushDeliveryService',
    );
    let mockPushSends = 0;
    push.send = async () => {
      mockPushSends++;
      return { statusCode: 201 };
    };
    const point = createECDH('prime256v1');
    point.generateKeys();
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-' + runId,
      keys: {
        p256dh: point.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort('blockedbyclient'),
    );
    context.on('request', (r) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith('/api/'))
        requests.push({ at: Date.now(), method: r.method(), path: u.pathname });
    });
    context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
    context.on('response', (r) => {
      if (r.status() >= 400 && responses.length < 40)
        responses.push({ path: new URL(r.url()).pathname, status: r.status() });
    });
    await context.addInitScript((subscription) => {
      window.__desktop = [];
      window.__pushDisconnects = 0;
      class SyntheticNotification {
        static get permission() {
          return window.localStorage.getItem('synthetic-notification-permission') ?? 'default';
        }
        static async requestPermission() {
          window.localStorage.setItem('synthetic-notification-permission', 'granted');
          return 'granted';
        }
        constructor(title, options) {
          this.title = title;
          this.options = options;
          window.__desktop.push(this);
        }
        close() {
          this.onclose?.();
        }
      }
      window.Notification = SyntheticNotification;
      let current = null;
      if ('PushManager' in window) {
        PushManager.prototype.getSubscription = async () => current;
        PushManager.prototype.subscribe = async () =>
          (current = {
            toJSON: () => subscription,
            unsubscribe: async () => {
              window.__pushDisconnects++;
              current = null;
              return true;
            },
          });
      }
    }, subscription);
    const login = async (page, email) => {
      await page.goto(origin + '/login');
      await page.getByLabel('Email address', { exact: true }).fill(email);
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL('**/app/**');
    };
    const page = await context.newPage();
    activePage = page;
    page.setDefaultTimeout(15000);
    await login(page, 'feature6-owner@example.test');
    await page.goto(origin + '/app/settings');
    await page.getByRole('heading', { name: 'Notifications & reminders' }).waitFor();
    let quietRequests = [],
      noticeReads = 0;
    if (reminderReview) {
      if (!restoreOnly) {
        const tasks = page
            .locator('details.reminder-rule')
            .filter({ hasText: 'Pending daily tasks' }),
          meetings = page
            .locator('details.reminder-rule')
            .filter({ hasText: 'Supervisor meetings' });
        await page.getByRole('heading', { name: 'Reminder preferences', exact: true }).waitFor();
        await tasks.locator('summary').click();
        await tasks.getByLabel('Local reminder time', { exact: true }).fill('18:23');
        await meetings.locator('summary').click();
        assert.equal(
          await meetings.getByLabel('Lead time 1 (minutes)', { exact: true }).inputValue(),
          '1440',
        );
        assert.equal(
          await meetings.getByLabel('Lead time 2 (minutes)', { exact: true }).inputValue(),
          '60',
        );
        await meetings.getByRole('button', { name: 'Add lead time', exact: true }).click();
        await meetings.getByLabel('Lead time 3 (minutes)', { exact: true }).fill('120');
        assert.equal(
          await meetings.getByRole('button', { name: 'Add lead time', exact: true }).isDisabled(),
          true,
        );
        checks.push('exact daily time and bounded multiple meeting lead controls');
        await page.getByLabel('Reminder timezone', { exact: true }).fill('Asia/Kathmandu');
        await page
          .getByRole('group', { name: 'Reminders', exact: true })
          .getByRole('switch', { name: 'Email', exact: true })
          .click();
        await meetings
          .getByRole('switch', { name: 'Supervisor meetings: Email', exact: true })
          .click();
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.getByText('Notification preferences saved.', { exact: true }).waitFor();
        await page.reload();
        await page.getByLabel('Reminder timezone', { exact: true }).waitFor();
        assert.equal(
          await page.getByLabel('Reminder timezone', { exact: true }).inputValue(),
          'Asia/Kathmandu',
        );
        const stored = await h.connection
          .collection('notification_preferences')
          .findOne({ userId: a.context.userId });
        assert.equal(stored.reminderSettings.rules.tasks.time, '18:23');
        assert.deepEqual(stored.reminderSettings.rules.meetings.leadMinutes, [1440, 60, 120]);
        assert.equal(stored.reminderSettings.rules.meetings.channels.email, true);
        assert.equal(stored.reminderSettings.rules.tasks.channels.email, false);
        checks.push('timezone, independent category channels and save/reload persistence');
        await page.getByRole('button', { name: 'Restore reminder defaults', exact: true }).click();
        assert.equal(
          (
            await h.connection
              .collection('notification_preferences')
              .findOne({ userId: a.context.userId })
          ).version,
          stored.version,
        );
        await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(
          await page.getByLabel('Reminder timezone', { exact: true }).inputValue(),
          'Asia/Kathmandu',
        );
        checks.push('restore defaults and cancel retain explicit-save protection');
        await page.getByRole('switch', { name: 'Enable all reminders', exact: true }).click();
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.getByText('Notification preferences saved.', { exact: true }).waitFor();
        const second = await context.newPage();
        await second.goto(origin + '/app/settings');
        await second.getByRole('switch', { name: 'Enable all reminders', exact: true }).waitFor();
        assert.equal(
          await second
            .getByRole('switch', { name: 'Enable all reminders', exact: true })
            .getAttribute('aria-checked'),
          'false',
        );
        await second.close();
        checks.push(
          'global reminder disable persists across tabs without changing other categories',
        );
        for (const [width, theme] of [
          [1366, 'dark'],
          [390, 'light'],
        ]) {
          await page.setViewportSize({ width, height: 800 });
          await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
          const size = await page.evaluate(() => ({
            width: window.innerWidth,
            scroll: document.documentElement.scrollWidth,
          }));
          assert.ok(size.scroll <= size.width + 2);
          await page.getByRole('switch', { name: 'Enable all reminders', exact: true }).focus();
          await page.keyboard.press('Space');
          assert.equal(
            await page
              .getByRole('switch', { name: 'Enable all reminders', exact: true })
              .getAttribute('aria-checked'),
            'true',
          );
          await page.getByRole('button', { name: 'Cancel', exact: true }).click();
        }
        checks.push('responsive dark/light reminder form and keyboard controls');
      } else {
        await page.getByRole('switch', { name: 'Enable all reminders', exact: true }).waitFor();
        await page.getByRole('switch', { name: 'Enable all reminders', exact: true }).click();
        const disabled = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === '/api/notifications/preferences' &&
            r.request().method() === 'POST',
        );
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        assert.ok((await disabled).ok());
      }
      await page.getByRole('button', { name: 'Restore reminder defaults', exact: true }).click();
      const email = page
        .getByRole('group', { name: 'Reminders', exact: true })
        .getByRole('switch', { name: 'Email', exact: true });
      if ((await email.getAttribute('aria-checked')) === 'true') await email.click();
      const saved = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/notifications/preferences' &&
          r.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
      assert.ok((await saved).ok());
      await page.getByText('Notification preferences saved.', { exact: true }).waitFor();
      const restored = await h.connection
        .collection('notification_preferences')
        .findOne({ userId: a.context.userId });
      assert.equal(restored.reminderSettings.enabled, true);
      assert.equal(restored.reminderSettings.rules.tasks.time, '18:00');
      assert.deepEqual(restored.reminderSettings.rules.meetings.leadMinutes, [1440, 60]);
      assert.equal(restored.reminderSettings.rules.meetings.channels.email, false);
      checks.push(
        'restored defaults persist and acceptance starts with optional external delivery off',
      );
    } else {
      let second;
      const title = 'Synthetic browser milestone';
      if (!remaining) {
        checks.push('genuine synthetic login and preference defaults');
        const readiness = page.getByRole('group', { name: 'Ready for manual validation' }),
          milestones = page.getByRole('group', { name: 'Research milestones' });
        await readiness.getByRole('switch', { name: 'Email', exact: true }).click();
        assert.equal(
          await h.connection.collection('notification_preferences').countDocuments({}),
          0,
        );
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.getByText('Notification preferences saved.', { exact: true }).waitFor();
        await page.reload();
        await readiness.getByRole('switch', { name: 'Email', exact: true }).waitFor();
        assert.equal(
          await readiness
            .getByRole('switch', { name: 'Email', exact: true })
            .getAttribute('aria-checked'),
          'true',
        );
        checks.push('explicit save and reload persistence');
        await readiness.getByRole('switch', { name: 'Email', exact: true }).click();
        await milestones.getByRole('switch', { name: 'Desktop', exact: true }).click();
        await page
          .getByRole('button', { name: 'Allow desktop notifications', exact: true })
          .click();
        await page.getByText('Desktop: granted', { exact: false }).waitFor();
        await page.getByText('Other notification quiet hours', { exact: true }).click();
        await page.getByLabel('Other notification quiet hours start').selectOption('8');
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        await page.getByText('Notification preferences saved.', { exact: true }).waitFor();
        const toast = page.locator('.toast').filter({ hasText: 'Notification preferences saved.' });
        await toast.hover();
        await page.mouse.move(0, 0);
        await toast.waitFor({ state: 'hidden', timeout: 8000 });
        checks.push('desktop permission and real toast hover/leave expiry');
        await page
          .getByRole('button', { name: 'Connect this browser for Web Push', exact: true })
          .click();
        await page.getByText('Browser connected.', { exact: false }).waitFor();
        assert.equal(
          await h.connection
            .collection('notification_push_subscriptions')
            .countDocuments({ userId: a.context.userId }),
          1,
        );
        await page.getByRole('button', { name: 'Disconnect Web Push', exact: true }).click();
        await page.getByText('Web Push disconnected on this browser.', { exact: true }).waitFor();
        assert.equal(
          await h.connection
            .collection('notification_push_subscriptions')
            .countDocuments({ userId: a.context.userId }),
          0,
        );
        checks.push('mocked browser subscription and authenticated disconnection');
        second = await context.newPage();
        second.setDefaultTimeout(15000);
        await second.goto(origin + '/app/notifications');
        await second.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
        const event = 'browser-milestone:' + runId;
        await h.writer.run(a.context, ['TASK_UPDATE'], (s) =>
          insertResearchNotice(
            h.connection,
            s,
            a.context,
            {
              key: event,
              category: 'milestones',
              title,
              description: 'No reward and no live external send.',
              route: '/app/notifications',
            },
            h.clock.now(),
          ),
        );
        await page.bringToFront();
        // An explicit settings action coalesces the existing global refresh; no test-only API.
        const tasksRule = page
          .locator('details.reminder-rule')
          .filter({ hasText: 'Pending daily tasks' });
        await tasksRule.locator('summary').click();
        await tasksRule.getByLabel('Local reminder time').fill('17:00');
        await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
        const id = noticeKey(a.context.userId, a.context.workspaceId, event);
        const deadline = Date.now() + 35000;
        while (
          Date.now() < deadline &&
          !(await h.connection
            .collection('notifications')
            .findOne({ _id: id, presentedAt: { $exists: true } }))
        )
          await new Promise((resolve) => setTimeout(resolve, 1000));
        assert.ok(
          await h.connection
            .collection('notifications')
            .findOne({ _id: id, presentedAt: { $exists: true } }),
        );
        const desktop = (
          await Promise.all([page, second].map((p) => p.evaluate(() => window.__desktop.length)))
        ).reduce((a, b) => a + b, 0);
        assert.equal(desktop, 1);
        checks.push('two-tab durable presentation deduplication');
        await page.goto(origin + '/app/notifications');
        await page.getByText(title, { exact: true }).first().waitFor();
        await page.getByRole('button', { name: 'Reminders', exact: true }).click();
        await page.getByText(title, { exact: true }).waitFor({ state: 'hidden' });
        assert.equal(await page.getByText(title, { exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Milestones', exact: true }).click();
        await page.getByText(title, { exact: true }).first().waitFor();
        checks.push('category filtering and persistent center history');
        await page.goto(origin + '/app/help#notification-guide');
        await page
          .getByRole('heading', { name: 'Notifications & reminders', exact: true })
          .waitFor();
        assert.equal(await page.locator('.toast').count(), 0);
        checks.push('navigation clears transient notices and updated guide opens');
      } else {
        second = await context.newPage();
        await second.goto(origin + '/app/notifications');
        await second.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
        await h.writer.run(a.context, ['TASK_UPDATE'], (session) =>
          insertResearchNotice(
            h.connection,
            session,
            a.context,
            {
              key: 'remaining:' + runId,
              category: 'milestones',
              title,
              description: 'Synthetic isolation fixture',
              route: '/app/notifications',
            },
            h.clock.now(),
          ),
        );
      }
      for (const [width, theme] of [
        [1366, 'dark'],
        [390, 'light'],
      ]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
        await page.goto(origin + '/app/settings');
        await page.getByRole('heading', { name: 'Notifications & reminders' }).waitFor();
        await page.getByRole('button', { name: 'Save preferences', exact: true }).waitFor();
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
        const dimensions = await page.evaluate(() => ({
          width: window.innerWidth,
          scroll: document.documentElement.scrollWidth,
        }));
        assert.ok(dimensions.scroll <= dimensions.width + 2);
        assert.ok(
          await page.getByRole('button', { name: 'Save preferences', exact: true }).isVisible(),
        );
      }
      checks.push('desktop/mobile layout in dark/light themes');
      await page.setViewportSize({ width: 1366, height: 800 });
      await page.bringToFront();
      await second.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const quietStart = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 32000));
      quietRequests = requests.filter((r) => r.at >= quietStart);
      noticeReads = quietRequests.filter(
        (r) => r.method === 'GET' && r.path === '/api/notifications',
      ).length;
      assert.equal(quietRequests.filter((r) => r.path === '/api/auth/csrf').length, 0);
      assert.equal(quietRequests.filter((r) => r.path === '/api/events/stream').length, 0);
      assert.ok(noticeReads <= 4);
      checks.push('bounded visible polling with no idle CSRF or SSE');
      const isolated = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await isolated.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort('blockedbyclient'),
      );
      const other = await isolated.newPage();
      await login(other, 'feature6-other@example.test');
      await other.goto(origin + '/app/notifications');
      await other.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
      assert.equal(await other.getByText(title, { exact: true }).count(), 0);
      checks.push('independent account cannot see owner research notices');
      await isolated.close();
    }
    assert.deepEqual(errors, []);
    assert.equal(mockPushSends, 0);
    record('browser-results.json', {
      status: 'PASS',
      checks,
      scope: reminderReview ? 'reminder-clarification' : 'notification-foundation',
      quietWindowSeconds: reminderReview ? 0 : 32,
      quietRequests: quietRequests.length,
      noticeReads,
      idleCsrf: 0,
      sseRequests: 0,
      mockedExternal: true,
      liveEmailPushSends: 0,
    });
    await browser.close();
    browser = null;
    settings.value.notifications.pushEnabled = false;
    if (keep) {
      const worker = h.get('modules/social/business/services/social-worker', 'SocialWorker');
      workerTimer = setInterval(() => void worker.tick(), 30000);
      workerTimer.unref();
      const guide =
        '# Feature 6 isolated acceptance\n\nApplication: ' +
        origin +
        '\nBackend: ' +
        h.base +
        '\nHealth: ' +
        h.base +
        '/api/health\n\nSynthetic owner: feature6-owner@example.test\nSynthetic other account: feature6-other@example.test\nPassword (both): ' +
        PASSWORD +
        '\n\nPID: ' +
        process.pid +
        '\nDatabase: ' +
        h.connection.name +
        '\n\nOnly synthetic data. Email uses the in-memory provider; Web Push is disabled after the mocked browser check. The standard worker tick is invoked by this acceptance runner because auth-test suppresses automatic workers. Do not use permanent accounts or real data. Stop only this PID when acceptance ends; forced process termination can leave the disposable database preserved. No production settings are loaded.\n';
      fs.writeFileSync(path.join(out, 'ACCEPTANCE.private.md'), guide, { mode: 0o600 });
      record('runtime.private.json', {
        pid: process.pid,
        origin,
        backend: h.base,
        database: h.connection.name,
        runId,
        status: 'READY_FOR_MANUAL_ACCEPTANCE',
      });
      fs.writeFileSync(
        path.resolve('.artifacts/feature-6-notifications/current-acceptance.private.json'),
        JSON.stringify({ directory: out, pid: process.pid, origin, backend: h.base }, null, 2) +
          '\n',
        { mode: 0o600 },
      );
      console.log(
        JSON.stringify({
          status: 'PASS',
          checks: checks.length,
          origin,
          backend: h.base,
          directory: out,
          kept: true,
        }),
      );
      const stop = () => void close().then(() => process.exit(0));
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      return;
    }
    await close();
    console.log(JSON.stringify({ status: 'PASS', checks: checks.length, directory: out }));
  } catch (error) {
    record('browser-results.json', {
      status: 'FAIL',
      checks,
      error: error.message,
      location: error.stack
        ?.split('\n')
        .find((line) => line.includes('feature6.browser.cjs'))
        ?.trim(),
      page: activePage?.url(),
      responses,
      visibleText: (
        await activePage
          ?.locator('body')
          .innerText()
          .catch(() => '')
      )?.slice(0, 1600),
    });
    await close().catch(() => {});
    throw error;
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

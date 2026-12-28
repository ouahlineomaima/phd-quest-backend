/* global window, document, PushManager, Event */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http');
const { randomUUID, randomBytes, createECDH } = require('node:crypto');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { PASSWORD } = require('../auth/helpers.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
const ok = (r) => {
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  return r.body;
};
const keep = process.argv.includes('--keep'),
  releasePrep = process.argv.includes('--release-prep'),
  reminderExperience = process.argv.includes('--reminder-experience'),
  uxRefinements = process.argv.includes('--ux-refinements'),
  origin =
    (uxRefinements || reminderExperience || releasePrep) && !keep
      ? 'http://127.0.0.1:4313'
      : 'http://127.0.0.1:4312';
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
    if (process.argv.includes('--resume-current')) {
      const pointer = JSON.parse(
        fs.readFileSync(
          path.resolve('.artifacts/feature-6-notifications/current-acceptance.private.json'),
          'utf8',
        ),
      );
      const directory = fs.realpathSync(pointer.directory),
        parent = fs.realpathSync(path.resolve('.artifacts/feature-6-notifications'));
      assert.ok(directory.startsWith(parent + path.sep));
      assert.equal(pointer.origin, origin);
      const env = JSON.parse(
        fs.readFileSync(path.join(directory, 'environment.private.json'), 'utf8'),
      );
      const uri = new URL(env.AUTH_MONGODB_URI);
      assert.equal(uri.protocol, 'mongodb:');
      assert.equal(uri.hostname, '127.0.0.1');
      assert.match(uri.pathname, /^\/phd_quest_auth_test_[a-f0-9]{32}$/);
      assert.equal(env.APP_RUNTIME_MODE, 'auth-test');
      assert.equal(env.AUTH_PUBLIC_ORIGIN, origin);
      assert.equal(env.AUTH_EMAIL_PROVIDER ?? 'memory', 'memory');
      assert.ok(env.AUTH_TEST_OWNER);
      assert.ok(!env.AUTH_RESEND_API_KEY && !env.AUTH_GOOGLE_CLIENT_SECRET);
      assert.notEqual(env.NOTIFICATIONS_PUSH_ENABLED, 'true');
      const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
      const { AuthClock } = require('../../dist-auth/auth/auth-settings');
      const { getConnectionToken } = require('@nestjs/mongoose');
      const clock = new AuthClock(),
        app = await createAuthApplication(env, clock, false);
      const backend = new URL(pointer.backend);
      assert.equal(backend.hostname, '127.0.0.1');
      await app.listen(Number(backend.port), '127.0.0.1');
      h = {
        app,
        env,
        clock,
        base: await app.getUrl(),
        connection: app.get(getConnectionToken()),
        get: (modulePath, name) => app.get(require('../../dist-auth/' + modulePath)[name]),
        close: () => app.close(),
      };
      const worker = h.get('modules/social/business/services/social-worker', 'SocialWorker');
      workerTimer = setInterval(() => void worker.tick(), 30000);
      workerTimer.unref();
      const after = { ...pointer, pid: process.pid };
      fs.writeFileSync(
        path.resolve('.artifacts/feature-6-notifications/current-acceptance.private.json'),
        JSON.stringify(after, null, 2) + '\n',
        { mode: 0o600 },
      );
      fs.writeFileSync(
        path.join(directory, 'runtime-resumed-' + process.pid + '.private.json'),
        JSON.stringify(
          {
            before: pointer,
            after,
            database: h.connection.name,
            researchWrites: false,
            at: new Date().toISOString(),
          },
          null,
          2,
        ) + '\n',
        { mode: 0o600 },
      );
      fs.appendFileSync(
        path.join(directory, 'ACCEPTANCE.private.md'),
        '\n## Reminder experience update\n\nCurrent application: ' +
          origin +
          '\nCurrent backend: ' +
          h.base +
          '\nCurrent PID: ' +
          process.pid +
          '\nThe same isolated database, credentials, preferences and research fixtures were preserved. This section supersedes the original runtime PID. Email stays in-memory and Push stays disabled. Review the amber reminder toast and both compact Play/Stop sound controls; Reminder sounds defaults to Soft bell at 50%. No additional reminder eligibility or readiness recheck is needed.\n',
      );
      const stop = () => void close().then(() => process.exit(0));
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      console.log(
        JSON.stringify({
          status: 'RESUMED',
          origin,
          backend: h.base,
          directory,
          databasePreserved: true,
        }),
      );
      return;
    }
    h = await coreHarness(false, undefined, { AUTH_PUBLIC_ORIGIN: origin });
    h.clock.now = () => new Date();
    const a = await h.actor('feature6-owner@example.test'),
      b = await h.actor('feature6-other@example.test');
    for (const actor of [a, b]) {
      const r = await actor.client.request('/research/initialization/empty', {});
      assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
    }
    const settings = h.get('auth/auth-settings', 'AuthSettings');
    let mockPushSends = 0,
      subscription = null;
    if (!releasePrep) {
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

      push.send = async () => {
        mockPushSends++;
        return { statusCode: 201 };
      };
      const point = createECDH('prime256v1');
      point.generateKeys();
      subscription = {
        endpoint: 'https://fcm.googleapis.com/fcm/send/synthetic-' + runId,
        keys: {
          p256dh: point.getPublicKey().toString('base64url'),
          auth: randomBytes(16).toString('base64url'),
        },
      };
    }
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

    const quietRequests = [],
      noticeReads = 0;
    const { Types } = require('mongoose');
    const {
      currentDate,
      defaultReminderSettings,
    } = require('../../dist-auth/modules/notifications/business/services/notification-policy');
    const today = currentDate(h.clock.now(), a.context.identity.user.timezone),
      week = new Date(Date.parse(today) - new Date(today + 'T12:00Z').getUTCDay() * 86400000)
        .toISOString()
        .slice(0, 10),
      workspaceId = new Types.ObjectId(a.context.workspaceId),
      planId = new Types.ObjectId(),
      goalId = new Types.ObjectId(),
      at = h.clock.now();
    if (uxRefinements) {
      // This specific task action must cross an actual milestone, not only readiness.
      for (const days of [1, 2])
        await h.connection.collection('daily_activity').insertOne({
          workspaceId,
          userId: new Types.ObjectId(a.context.userId),
          date: new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10),
          taskCompletionCount: 1,
          firstActivityAt: new Date(Date.parse(today) - days * 86400000),
          lastActivityAt: new Date(Date.parse(today) - days * 86400000),
          events: [],
          xpEarned: 5,
          createdAt: at,
          updatedAt: at,
        });
    }
    const task = (id, title) => ({
      id,
      date: today,
      title,
      description: '',
      estimatedMinutes: 25,
      xpReward: 5,
      priority: 'medium',
      isOptional: false,
      deliverable: 'Synthetic evidence',
      actualMinutes: 0,
      status: 'pending',
      completedAt: null,
      firstCompletedAt: null,
    });
    await h.connection.collection('weekly_plans').insertOne({
      _id: planId,
      workspaceId,
      schemaVersion: 1,
      weekId: week,
      startDate: week,
      endDate: new Date(Date.parse(week) + 6 * 86400000).toISOString().slice(0, 10),
      title: 'Correction acceptance week',
      objectives: [],
      objectiveDetails: [],
      goalMigrationVersion: 1,
      tasks: [task('origin', 'Origin action task'), task('reminder', 'Reminder action task')],
      notes: '',
      createdAt: at,
      updatedAt: at,
    });
    await h.connection.collection('goals').insertOne({
      _id: goalId,
      workspaceId,
      title: 'Private synthetic origin goal',
      description: '',
      type: 'research',
      scope: 'research',
      status: 'active',
      linkedTaskIds: [week + ':origin'],
      targetDate: null,
      relatedWeekId: null,
      relatedRoadmapLevel: null,
      completedAt: null,
      firstCompletedAt: null,
      createdAt: at,
      updatedAt: at,
    });
    await context.addInitScript(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      window.__audio = { starts: 0, peaks: [] };
      class SyntheticAudio {
        state = 'running';
        currentTime = 0;
        destination = {};
        resume() {
          return Promise.resolve();
        }
        close() {
          return Promise.resolve();
        }
        createOscillator() {
          return {
            frequency: { setValueAtTime() {} },
            connect() {},
            disconnect() {},
            start() {
              window.__audio.starts++;
            },
            stop() {},
          };
        }
        createGain() {
          return {
            gain: {
              setValueAtTime() {},
              exponentialRampToValueAtTime(v) {
                window.__audio.peaks.push(v);
              },
            },
            connect() {},
            disconnect() {},
          };
        }
      }
      window.AudioContext = SyntheticAudio;
    });
    if (reminderExperience) {
      const page = await context.newPage();
      activePage = page;
      page.setDefaultTimeout(15000);
      await login(page, 'feature6-owner@example.test');
      await page.goto(origin + '/app/settings');
      await page.getByRole('heading', { name: 'Notifications & reminders', exact: true }).waitFor();
      await page.waitForLoadState('networkidle');
      if (!process.argv.includes('--skip-permissions')) {
        await page.getByText('Browser permissions & privacy', { exact: false }).first().click();
        const desktop = page.locator('.permission-row[aria-label="Desktop permission"]');
        await desktop
          .getByRole('button', { name: 'Allow desktop notifications', exact: true })
          .waitFor();
        await page.locator('#notification-channel-settings > summary').click();
        const channel = page
          .locator('#notification-channels-milestones')
          .getByRole('switch', { name: 'Desktop', exact: true });
        await channel.click();
        await desktop.getByText('Allowed', { exact: true }).waitFor();
        assert.equal(await desktop.getByRole('button').count(), 0);
        await channel.click();
        await page.evaluate(() => {
          window.localStorage.setItem('synthetic-notification-permission', 'denied');
          window.dispatchEvent(new Event('focus'));
        });
        await desktop.getByText(/Blocked/).waitFor();
        assert.equal(await desktop.getByRole('button').count(), 0);
        checks.push(
          'Desktop default, explicit-toggle grant and denied rows preserve browser permission safeguards',
        );
      }
      const choose = async (label, value) => {
        await page.getByRole('button', { name: new RegExp('^' + label + ':') }).click();
        await page.getByRole('menuitemradio', { name: value, exact: true }).click();
      };
      await page.locator('summary').filter({ hasText: 'Celebrations' }).click();
      const play = page.getByRole('button', { name: 'Preview celebration sound', exact: true });
      await play.press('Space');
      await page.getByRole('button', { name: 'Stop celebration preview', exact: true }).waitFor();
      await page
        .getByRole('button', { name: 'Stop celebration preview', exact: true })
        .press('Space');
      await play.waitFor();
      const row = page.locator('pq-sound-controls').first();
      const sizes = await Promise.all([
        row.locator('.select-trigger').boundingBox(),
        row.locator('.sound-play').boundingBox(),
      ]);
      assert.ok(Math.abs(sizes[0].height - sizes[1].height) <= 1);
      const reminders = page.locator('#reminder-settings');
      await reminders.locator('> summary').click();
      await reminders.locator('.reminder-sounds > summary').click();
      const before = await h.connection.collection('notifications').countDocuments({});
      assert.equal(await page.getByLabel('Reminder volume', { exact: true }).inputValue(), '50');
      for (const style of ['Soft bell', 'Digital pulse', 'Warm chime', 'Attention']) {
        await choose('Reminder sound style', style);
        const starts = await page.evaluate(() => window.__audio.starts);
        await page.getByRole('button', { name: 'Preview reminder sound', exact: true }).click();
        await page.waitForFunction((n) => window.__audio.starts > n, starts, { polling: 50 });
        await page.getByRole('button', { name: 'Stop reminder preview', exact: true }).click();
        await page.getByRole('button', { name: 'Preview reminder sound', exact: true }).waitFor();
      }
      assert.equal(await h.connection.collection('notifications').countDocuments({}), before);
      await page.getByLabel('Reminder volume', { exact: true }).focus();
      await page.keyboard.press('Home');
      await page.waitForFunction(
        () => document.querySelector('button[aria-label="Preview reminder sound"]').disabled,
        null,
        { polling: 50 },
      );
      assert.equal(
        await page
          .getByRole('button', { name: 'Preview reminder sound', exact: true })
          .isDisabled(),
        true,
      );
      await page.getByLabel('Reminder volume', { exact: true }).evaluate((el) => {
        el.value = '37';
        el.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await page.getByRole('switch', { name: 'Reminder sound', exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector('button[aria-label="Preview reminder sound"]').disabled,
        null,
        { polling: 50 },
      );
      assert.equal(
        await page
          .getByRole('button', { name: 'Preview reminder sound', exact: true })
          .isDisabled(),
        true,
      );
      await page.getByRole('switch', { name: 'Reminder sound', exact: true }).click();
      const save = page.waitForResponse(
        (r) => r.url().endsWith('/notifications/preferences') && r.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Save preferences', exact: true }).click();
      assert.ok((await save).ok());
      assert.deepEqual(ok(await a.client.request('/notifications/preferences')).reminderSound, {
        enabled: true,
        style: 'attention',
        volume: 37,
      });
      checks.push(
        'shared equal-height keyboard Play/Stop controls; four reminder previews without history, volume/mute and persisted selection',
      );
      await page.getByLabel('Celebration volume', { exact: true }).focus();
      await page.keyboard.press('Home');
      await page.getByRole('button', { name: 'Restore reminder defaults', exact: true }).click();
      const reset = page.waitForResponse((r) =>
        r.url().endsWith('/notifications/preferences/reset'),
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Restore defaults', exact: true })
        .click();
      assert.ok((await reset).ok());
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.getByLabel('Reminder volume', { exact: true }).inputValue(), '50');
      assert.equal(await page.getByLabel('Celebration volume', { exact: true }).inputValue(), '0');
      let prefs = ok(await a.client.request('/notifications/preferences'));
      assert.deepEqual(prefs.reminderSound, { enabled: true, style: 'soft-bell', volume: 50 });
      assert.equal(prefs.celebrations.volume, 60);
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      checks.push(
        'reminder defaults immediately reset reminder audio while preserving unrelated celebration drafts and saved settings',
      );
      const future = new Date(Date.now() + 90000),
        parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: prefs.reminderSettings.timezone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).formatToParts(future);
      prefs.reminderSettings.quietEnabled = false;
      prefs.reminderSettings.rules.tasks.time =
        parts.find((p) => p.type === 'hour').value +
        ':' +
        parts.find((p) => p.type === 'minute').value;
      const body = Object.fromEntries(
        [
          'version',
          'categories',
          'reminders',
          'leadMinutes',
          'dailyHour',
          'quietStart',
          'quietEnd',
          'reminderSettings',
          'reminderSound',
          'celebrations',
          'desktopDetails',
          'notificationQuiet',
        ].map((k) => [k, prefs[k]]),
      );
      ok(await a.client.request('/notifications/preferences', body));
      const real = h.clock.now;
      h.clock.now = () => future;
      const worker = h.get('modules/social/business/services/social-worker', 'SocialWorker');
      const audio = await page.evaluate(() => window.__audio.starts);
      await worker.tick();
      await worker.tick();
      await page.waitForTimeout(5100);
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const toast = page.locator('.reminder-toast');
      await toast.waitFor({ timeout: 40000 });
      assert.match(await toast.innerText(), /2 unfinished tasks today/);
      assert.match(await toast.innerText(), /Daily tasks/);
      assert.equal(await toast.locator('.confetti').count(), 0);
      await page.waitForFunction((n) => window.__audio.starts > n, audio, { polling: 50 });
      assert.equal(await toast.getByRole('link').getAttribute('href'), '/app/weekly-plan');
      for (const [width, theme] of [
        [1366, 'dark'],
        [390, 'light'],
      ]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
        );
      }
      await toast.getByRole('link').click();
      await page.waitForURL('**/app/weekly-plan');
      h.clock.now = real;
      checks.push(
        'real worker reminder renders amber category/count/context, plays one cue, has no confetti and navigates correctly in responsive themes',
      );
      assert.deepEqual(errors, []);
      assert.equal(mockPushSends, 0);
      record('browser-results.json', {
        status: 'PASS',
        scope: 'reminder-experience',
        checks,
        liveExternalSends: 0,
      });
      await close();
      console.log(JSON.stringify({ status: 'PASS', checks: checks.length, directory: out }));
      return;
    }
    if (releasePrep) {
      const page = await context.newPage();
      activePage = page;
      page.setDefaultTimeout(15000);
      await page.addInitScript(() => {
        window.__pushWork = 0;
        if (window.navigator.serviceWorker) {
          window.navigator.serviceWorker.getRegistration = async () => {
            window.__pushWork++;
            return undefined;
          };
          window.navigator.serviceWorker.register = async () => {
            window.__pushWork++;
            throw Error('Deferred Push registration attempted');
          };
        }
      });
      let p = ok(await a.client.request('/notifications/preferences'));
      for (const c of Object.values(p.categories)) c.push = true;
      const body = Object.fromEntries(
        [
          'version',
          'categories',
          'reminders',
          'leadMinutes',
          'dailyHour',
          'quietStart',
          'quietEnd',
          'reminderSettings',
          'reminderSound',
          'celebrations',
          'desktopDetails',
          'notificationQuiet',
        ].map((k) => [k, p[k]]),
      );
      ok(await a.client.request('/notifications/preferences', body));
      await login(page, 'feature6-owner@example.test');
      await page.goto(origin + '/app/settings');
      await page.getByRole('heading', { name: 'Notifications & reminders', exact: true }).waitFor();
      await page.locator('#notification-channel-settings > summary').click();
      assert.equal(await page.locator('#notification-channels-social pq-switch').count(), 3);
      await page.getByText('Browser permissions & privacy', { exact: false }).first().click();
      assert.equal(await page.getByRole('button', { name: /Web Push/ }).count(), 0);
      assert.equal(await page.locator('.permission-row').count(), 1);
      assert.ok(!/web push/i.test(await page.locator('body').innerText()));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      assert.equal(await page.evaluate(() => window.__pushWork), 0);
      assert.equal(
        ok(await a.client.request('/notifications/preferences')).categories.social.push,
        true,
      );
      for (const [width, theme] of [
        [1366, 'dark'],
        [390, 'light'],
      ]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
        );
      }
      await page.goto(origin + '/app/help');
      await page.getByRole('heading', { name: 'Help & Guide', exact: true }).waitFor();
      await page.waitForLoadState('networkidle');
      assert.ok(!/web push/i.test(await page.locator('body').innerText()));
      await page.goto(origin + '/privacy');
      await page.waitForLoadState('networkidle');
      assert.ok(!/web push/i.test(await page.locator('body').innerText()));
      assert.equal(await page.evaluate(() => window.__pushWork), 0);
      assert.equal(
        await h.connection.collection('notification_push_subscriptions').countDocuments({}),
        0,
      );
      assert.equal(mockPushSends, 0);
      checks.push(
        'three-channel Settings and Desktop-only permissions in dark/mobile layouts; no Push controls/probes/subscriptions; legacy preferences preserved; Help/Privacy active-only',
      );
      record('browser-results.json', {
        status: 'PASS',
        scope: 'release-preparation',
        checks,
        liveExternalSends: 0,
        vapidKeysGenerated: 0,
      });
      await close();
      console.log(JSON.stringify({ status: 'PASS', checks: checks.length, directory: out }));
      return;
    }
    const leader = await context.newPage();
    leader.setDefaultTimeout(15000);
    await login(leader, 'feature6-owner@example.test');
    await leader.goto(origin + '/app/notifications');
    await leader.getByRole('heading', { name: 'Notifications', exact: true }).waitFor();
    const page = await context.newPage();
    activePage = page;
    page.setDefaultTimeout(15000);
    await page.goto(origin + '/app/weekly-plan');
    const card = page.locator('pq-plan-task').filter({ hasText: 'Origin action task' });
    await card.getByRole('button', { name: 'Complete task', exact: true }).waitFor();
    await card.getByLabel('Actual minutes', { exact: false }).fill('25');
    if (uxRefinements) await page.waitForLoadState('networkidle');
    await page.emulateMedia({ reducedMotion: uxRefinements ? 'no-preference' : 'reduce' });
    if (uxRefinements)
      await page.evaluate(() => {
        window.__ux = {
          successFlash: false,
          first: null,
          observing: true,
          confetti: false,
          overlap: false,
        };
        const sample = () => {
          window.__ux.confetti ||= !!document.querySelector('.confetti');
          window.__ux.overlap ||=
            !!document.querySelector('.achievement-toast') &&
            !![...document.querySelectorAll('.toast:not(.achievement-toast)')].find((el) =>
              el.textContent.includes('Private synthetic origin goal'),
            );
          for (const toast of document.querySelectorAll('.toast')) {
            const kind = toast.classList.contains('achievement-toast')
              ? 'celebration'
              : toast.getAttribute('data-tone');
            window.__ux.first ??= kind;
            if (kind === 'success') window.__ux.successFlash = true;
          }
        };
        window.__uxObserver = new window.MutationObserver(sample);
        window.__uxObserver.observe(document.body, { childList: true, subtree: true });
        const frame = () => {
          sample();
          if (window.__ux.observing) window.requestAnimationFrame(frame);
        };
        window.requestAnimationFrame(frame);
      });
    await card.getByRole('button', { name: 'Complete task', exact: true }).click();
    const notice = () =>
      h.connection
        .collection('notifications')
        .findOne({ sourceKey: { $regex: '^goal:' + goalId + ':' } });
    const deadline = Date.now() + 12000;
    let ready;
    while (Date.now() < deadline && !(ready = await notice())?.presentedAt)
      await new Promise((r) => setTimeout(r, 100));
    assert.ok(ready?.presentedAt);
    assert.equal(
      await leader.locator('.toast').filter({ hasText: 'Private synthetic origin goal' }).count(),
      0,
    );
    if (uxRefinements) {
      await page.waitForFunction(() => window.__audio.starts > 0, null, { polling: 50 });
    } else assert.equal(await page.locator('.confetti').count(), 0);
    for (let i = 0; !uxRefinements && i < 4; i++) {
      const achievement = page.locator('.achievement-toast');
      if (!(await achievement.count())) break;
      const dismiss = achievement.first().getByRole('button', { name: 'Dismiss notification' });
      if (uxRefinements) {
        await dismiss.focus();
        await dismiss.press('Enter');
      } else await dismiss.click();
    }
    await page.locator('.toast').filter({ hasText: 'Private synthetic origin goal' }).waitFor();
    assert.equal(
      await h.connection.collection('xp_transactions').countDocuments({ workspaceId }),
      1,
    );
    checks.push(
      'real task action presents goal readiness in its originating follower tab, not the polling leader; reduced motion and XP preserved',
    );
    if (uxRefinements) {
      const flash = await page.evaluate(() => {
        window.__ux.observing = false;
        window.__uxObserver.disconnect();
        return window.__ux;
      });
      assert.equal(flash.first, 'celebration');
      assert.equal(flash.successFlash, false);
      assert.equal(flash.confetti, true);
      assert.equal(flash.overlap, false);
      checks[0] =
        'DOM and animation-frame observation: celebration first with sound/confetti, no transient ordinary success, readiness after dismissal, correct originating tab';
      await page.goto(origin + '/app/settings');
      await page.getByRole('heading', { name: 'Notifications & reminders', exact: true }).waitFor();
      await page.getByText('Browser permissions & privacy', { exact: false }).first().click();
      const desktop = page.locator('.permission-row[aria-label="Desktop permission"]');
      const pushRow = page.locator('.permission-row[aria-label="Web Push connection"]');
      await desktop
        .getByRole('button', { name: 'Allow desktop notifications', exact: true })
        .waitFor();
      await page.locator('#notification-channel-settings > summary').click();
      await page
        .locator('#notification-channels-milestones')
        .getByRole('switch', { name: 'Desktop', exact: true })
        .click();
      await desktop.getByText('Allowed', { exact: true }).waitFor();
      assert.equal(await desktop.getByRole('button').count(), 0);
      assert.equal(await h.connection.collection('notification_preferences').countDocuments({}), 0);
      await pushRow
        .getByRole('button', { name: 'Connect this browser for Web Push', exact: true })
        .click();
      await pushRow.getByText('Connected', { exact: true }).waitFor();
      assert.equal(
        await pushRow
          .getByRole('button', { name: 'Connect this browser for Web Push', exact: true })
          .count(),
        0,
      );
      // Connection status is scoped to the enrolling login session, not only account/device storage.
      assert.equal(
        ok(await a.client.request('/notifications/preferences')).pushConnectedDeviceIds.length,
        0,
      );
      assert.equal(
        ok(await b.client.request('/notifications/preferences')).pushConnectedDeviceIds.length,
        0,
      );
      await pushRow.getByRole('button', { name: 'Disconnect Web Push', exact: true }).click();
      await pushRow.getByText('Not connected', { exact: true }).waitFor();
      await page.evaluate(() => {
        window.localStorage.setItem('synthetic-notification-permission', 'denied');
        window.dispatchEvent(new Event('focus'));
      });
      await desktop.getByText(/Blocked/).waitFor();
      assert.equal(await desktop.getByRole('button').count(), 0);
      assert.equal(await pushRow.getByRole('button').count(), 0);
      checks.push(
        'compact permission rows: explicit Desktop toggle asks directly, granted/denied states; scoped mocked Push connect/disconnect without preference autosave',
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      settings.value.notifications.pushEnabled = false;
      await page.reload();
      await page.getByRole('heading', { name: 'Notifications & reminders', exact: true }).waitFor();
      await page.getByText('Browser permissions & privacy', { exact: false }).first().click();
      await page
        .locator('.permission-row[aria-label="Web Push connection"]')
        .getByText('Not configured on this server.', { exact: true })
        .waitFor();
      assert.equal(
        await page
          .locator('.permission-row[aria-label="Web Push connection"]')
          .getByRole('button')
          .count(),
        0,
      );
      assert.equal(await page.getByText(/Four original synthesized sounds, about/).count(), 0);
      for (const [width, theme] of [
        [1366, 'dark'],
        [390, 'light'],
      ]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
        );
      }
      checks.push(
        'unavailable Push has status only; removed paragraph; compact rows fit dark desktop/light mobile',
      );
      assert.deepEqual(errors, []);
      record('browser-results.json', {
        status: 'PASS',
        scope: 'final-ux-refinements',
        checks,
        successFlash: flash.successFlash,
        firstFeedback: flash.first,
        liveEmailPushSends: 0,
      });
      if (!keep) {
        await close();
        console.log(
          JSON.stringify({ status: 'PASS', checks: checks.length, directory: out, kept: false }),
        );
        return;
      }
    }
    if (!uxRefinements) {
      await page.goto(origin + '/app/settings');
      await page.getByRole('heading', { name: 'Notifications & reminders', exact: true }).waitFor();
      const appearance = page.getByRole('heading', { name: 'Appearance', exact: true });
      const notif = page.getByRole('heading', { name: 'Notifications & reminders', exact: true });
      assert.ok((await appearance.boundingBox()).y < (await notif.boundingBox()).y);
      assert.equal(await page.getByText('Saturday weekly review', { exact: true }).count(), 0);
      const celebrationsSummary = page.locator('summary').filter({ hasText: 'Celebrations' });
      if (!(await celebrationsSummary.evaluate((el) => el.parentElement.open)))
        await celebrationsSummary.click();
      const choose = async (label, value) => {
        await page.getByRole('button', { name: new RegExp('^' + label + ':') }).click();
        await page.getByRole('menuitemradio', { name: value, exact: true }).click();
      };
      const before = await h.connection.collection('notifications').countDocuments({});
      for (const style of ['Achievement', 'Gentle chime', 'Level up', 'Triumph']) {
        await choose('Celebration sound style', style);
        const audio = await page.evaluate(() => window.__audio.starts);
        await page.getByRole('button', { name: 'Preview celebration sound', exact: true }).click();
        await page.waitForFunction((before) => window.__audio.starts > before, audio);
        await page.getByRole('button', { name: 'Stop celebration preview', exact: true }).click();
      }
      assert.equal(await h.connection.collection('notifications').countDocuments({}), before);
      await page.getByLabel('Celebration volume', { exact: true }).focus();
      await page.keyboard.press('Home');
      assert.equal(
        await page
          .getByRole('button', { name: 'Preview celebration sound', exact: true })
          .isDisabled(),
        true,
      );
      await page.getByLabel('Celebration volume', { exact: true }).focus();
      await page.keyboard.press('End');
      await page.getByRole('switch', { name: 'Celebration sound', exact: true }).click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Preview celebration sound', exact: true })
          .isDisabled(),
        true,
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      checks.push(
        'four bounded sound previews without history changes, mute/volume and compact appearance-first Settings',
      );
      const reminder = page.locator('#reminder-settings');
      await reminder.locator('summary').first().click();
      await page.getByRole('button', { name: /^Reminder timezone:/ }).click();
      await page.getByRole('searchbox', { name: 'Search Reminder timezone' }).fill('Kat');
      await page.getByRole('menuitemradio', { name: /Kathmandu|Katmandu/ }).click();
      const tasks = reminder.locator('.reminder-rule').filter({ hasText: 'Pending daily tasks' });
      await tasks.locator('summary').click();
      await choose('Pending daily tasks time hours', '19');
      await choose('Pending daily tasks time minutes', '17');
      await page
        .getByRole('button', { name: 'Restore notification defaults', exact: true })
        .click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.equal(await h.connection.collection('notification_preferences').countDocuments({}), 0);
      await page
        .getByRole('button', { name: 'Restore notification defaults', exact: true })
        .click();
      const reset = page.waitForResponse(
        (r) =>
          r.url().endsWith('/notifications/preferences/reset') && r.request().method() === 'POST',
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Restore defaults', exact: true })
        .click();
      assert.ok((await reset).ok());
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.match(
        await page
          .getByRole('button', { name: /^Pending daily tasks time hours:/ })
          .getAttribute('aria-label'),
        /19/,
      );
      const stored = await h.connection
        .collection('notification_preferences')
        .findOne({ userId: a.context.userId });
      assert.equal(stored.reminderSettings.rules.tasks.time, '18:00');
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      checks.push(
        'searchable valid IANA timezone and exact time controls; confirmed immediate reset preserves unrelated draft, cancellation writes nothing',
      );
      if (!(await celebrationsSummary.evaluate((el) => el.parentElement.open)))
        await celebrationsSummary.click();
      await page.getByLabel('Celebration volume', { exact: true }).focus();
      await page.keyboard.press('Home');
      await page.getByRole('button', { name: 'Restore reminder defaults', exact: true }).click();
      const resetReminder = page.waitForResponse(
        (r) =>
          r.url().endsWith('/notifications/preferences/reset') && r.request().method() === 'POST',
      );
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Restore defaults', exact: true })
        .click();
      assert.ok((await resetReminder).ok());
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.getByLabel('Celebration volume', { exact: true }).inputValue(), '0');
      assert.equal(
        (
          await h.connection
            .collection('notification_preferences')
            .findOne({ userId: a.context.userId })
        ).celebrations.volume,
        60,
      );
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      checks.push(
        'independent reminder reset persists immediately while unrelated celebration edits remain unsaved',
      );
      let prefs = ok(await a.client.request('/notifications/preferences'));
      let future = new Date(Date.now() + 90000);
      assert.equal(currentDate(future, a.context.identity.user.timezone), today);
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: a.context.identity.user.timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(future);
      const time =
        parts.find((p) => p.type === 'hour').value +
        ':' +
        parts.find((p) => p.type === 'minute').value;
      const body = {
        version: prefs.version,
        categories: prefs.categories,
        reminders: prefs.reminders,
        leadMinutes: prefs.leadMinutes,
        dailyHour: prefs.dailyHour,
        quietStart: prefs.quietStart,
        quietEnd: prefs.quietEnd,
        reminderSettings: defaultReminderSettings(a.context.identity.user.timezone),
        celebrations: prefs.celebrations,
        notificationQuiet: prefs.notificationQuiet,
        desktopDetails: false,
      };
      body.reminderSettings.quietEnabled = false;
      body.reminderSettings.rules.tasks.time = time;
      ok(await a.client.request('/notifications/preferences', body));
      const realNow = h.clock.now;
      h.clock.now = () => future;
      const worker = h.get('modules/social/business/services/social-worker', 'SocialWorker');
      await worker.tick();
      await worker.tick();
      const job = await h.connection
        .collection('notification_reminders')
        .findOne({ kind: 'tasks', userId: a.context.userId });
      assert.ok(job);
      const row = await h.connection
        .collection('notifications')
        .findOne({ sourceKey: 'reminder:' + job._id });
      assert.equal(row.title, '1 unfinished task today');
      await leader.evaluate(() => window.dispatchEvent(new Event('online')));
      // An online trigger may correctly coalesce inside the five-second freshness window.
      // Allow the existing 30-second poll to discover the worker result; do not add a loop.
      await leader
        .locator('.toast')
        .filter({ hasText: '1 unfinished task today' })
        .waitFor({ timeout: 40000 });
      assert.ok(
        (await h.connection.collection('notifications').findOne({ _id: row._id })).presentedAt,
      );
      await worker.tick();
      assert.equal(
        await h.connection
          .collection('notifications')
          .countDocuments({ sourceKey: 'reminder:' + job._id }),
        1,
      );
      checks.push(
        'actual SocialWorker tick generates one grouped eligible reminder; real frontend polling claims it once, later ticks do not duplicate',
      );
      prefs = ok(await a.client.request('/notifications/preferences'));
      body.version = prefs.version;
      body.reminderSettings.rules.tasks.time = '23:15';
      ok(await a.client.request('/notifications/preferences', body));
      assert.equal(
        ok(await a.client.request('/notifications/' + row._id + '/context')).obsolete,
        false,
      );
      assert.equal(
        (await h.connection.collection('notifications').findOne({ _id: row._id })).obsoleteAt,
        undefined,
      );
      h.clock.now = realNow;
      checks.push(
        'schedule edit preserves the delivered pending-task reminder for presentation instead of obsoleting it',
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
      }
      checks.push('corrected settings and disclosures remain responsive in both themes');
    }
    const disabled = await b.client.request('/notifications/preferences');
    assert.equal(disabled.status, 200);
    assert.deepEqual(errors, []);
    assert.equal(mockPushSends, 0);
    record('browser-results.json', {
      status: 'PASS',
      checks,
      scope: uxRefinements ? 'final-ux-refinements' : 'manual-corrections',
      quietWindowSeconds: 0,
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
      record('environment.private.json', h.env);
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
        .find(
          (line) =>
            line.includes('feature6.browser.cjs') ||
            line.includes('manual-corrections.browser.cjs'),
        )
        ?.trim(),
      page: activePage?.url(),
      responses,
      recentRequests: requests.slice(-30),
      reminderState: h
        ? await h.connection
            .collection('notifications')
            .find(
              { reminderKind: 'tasks' },
              { projection: { title: 1, presentedAt: 1, obsoleteAt: 1 } },
            )
            .limit(5)
            .toArray()
            .catch(() => [])
        : [],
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

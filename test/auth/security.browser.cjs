/* Focused Feature 4.2 case: existing owned harness/browser, built frontend, local mocks only. */
/* global window, document, crypto */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { harness, verified, PASSWORD, tokenFrom } = require('./helpers.cjs');
const { mockOidc } = require('./mock-oidc.cjs');
const { launchBrowser } = require('../safety/browser.cjs');
const { AuthSettings } = require('../../dist-auth/auth/auth-settings');
const {
  TurnstileService,
} = require('../../dist-auth/modules/auth/business/services/turnstile.service');
const {
  AbuseRepository,
} = require('../../dist-auth/modules/auth/persistence/repositories/abuse.repository');
const privateFiles = require('../../scripts/research-migration/private-files.cjs');
const origin = 'http://localhost:4302',
  frontend = path.resolve(__dirname, '../../../phd-quest-frontend/dist/phd-quest/browser');
const keep = process.argv.includes('--acceptance');
function mockWidget() {
  const nodes = new Map();
  window.turnstile = {
    render(element, options) {
      const id = crypto.randomUUID(),
        box = document.createElement('div');
      box.dataset.mockAction = options.action;
      box.dataset.mockTheme = options.theme;
      box.style.cssText =
        'display:flex;gap:8px;flex-wrap:wrap;padding:12px;border:1px solid currentColor;border-radius:8px;max-width:100%;font-size:12px';
      for (const [label, action] of [
        [
          'Complete synthetic check',
          () => options.callback(options.action + ':' + crypto.randomUUID()),
        ],
        ['Expire check', () => options['expired-callback']()],
        ['Fail check', () => options['error-callback']()],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button';
        button.textContent = label;
        button.onclick = action;
        box.append(button);
      }
      element.append(box);
      nodes.set(id, box);
      return id;
    },
    remove(id) {
      nodes.get(id)?.remove();
      nodes.delete(id);
    },
  };
}
async function main() {
  const provider = await mockOidc();
  let h,
    server,
    browser,
    retained = false;
  const cases = [],
    faults = [],
    directory = path.resolve(__dirname, '../../.artifacts/security-acceptance');
  try {
    assert.ok(
      fs.existsSync(path.join(frontend, 'index.html')),
      'Build frontend once before this pass',
    );
    h = await harness(
      {
        AUTH_SECURITY_MODE: 'enforce',
        AUTH_PUBLIC_ORIGIN: origin,
        AUTH_PORT: '3102',
        AUTH_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
        AUTH_TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        AUTH_GOOGLE_CLIENT_ID: 'mock-client',
        AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
        AUTH_OIDC_TEST_ISSUER: provider.issuer,
      },
      [],
      undefined,
      3102,
    );
    h.mail = h.mail.delivery;
    const suffix = randomUUID().slice(0, 8),
      email = 'review-' + suffix + '@example.test',
      friend = 'friend-' + suffix + '@example.test';
    const primary = h.client(),
      other = h.client();
    await verified(h, primary, email);
    await verified(h, other, friend);
    const initialized = await primary.request('/research/initialization', {});
    assert.ok([200, 201].includes(initialized.status));
    const settings = h.app.get(AuthSettings).value;
    settings.security.turnstile.mode = 'required';
    h.app.get(TurnstileService).request = async (_url, options) => {
      const body = JSON.parse(options.body),
        parts = String(body.response).split(':');
      return new Response(
        JSON.stringify({
          success: parts.length === 2 && /^[a-f0-9-]{36}$/.test(parts[1]),
          hostname: 'localhost',
          action: parts[0],
          challenge_ts: h.clock.now().toISOString(),
        }),
        { status: 200 },
      );
    };
    server = createServer(async (request, response) => {
      try {
        const url = new URL(request.url, origin);
        if (url.pathname === '/__synthetic/google') {
          const authorization = new URL(url.searchParams.get('request'));
          assert.equal(authorization.origin, provider.issuer);
          const query = provider.authorize(authorization.href, {
            sub: 'security-ui-mock',
            email: 'security-ui@gmail.com',
            email_verified: true,
          });
          response.writeHead(302, { location: origin + '/api/auth/google/callback?' + query });
          response.end();
          return;
        }
        if (url.pathname.startsWith('/api/')) {
          const chunks = [];
          for await (const chunk of request) chunks.push(chunk);
          const headers = { ...request.headers };
          delete headers.host;
          delete headers.connection;
          const upstream = await fetch(h.base + url.pathname + url.search, {
            method: request.method,
            headers,
            body: chunks.length ? Buffer.concat(chunks) : undefined,
            redirect: 'manual',
          });
          for (const [key, value] of upstream.headers)
            if (
              ![
                'set-cookie',
                'transfer-encoding',
                'content-length',
                'connection',
                'content-encoding',
              ].includes(key)
            )
              response.setHeader(key, value);
          response.setHeader('set-cookie', upstream.headers.getSetCookie());
          response.statusCode = upstream.status;
          const text = await upstream.text();
          if (
            ['/api/auth/google/start', '/api/auth/identities/google/link'].includes(url.pathname) &&
            upstream.ok
          ) {
            const result = JSON.parse(text);
            result.authorizationUrl =
              origin + '/__synthetic/google?request=' + encodeURIComponent(result.authorizationUrl);
            response.end(JSON.stringify(result));
          } else response.end(text);
          return;
        }
        const requested = path.resolve(frontend, '.' + decodeURIComponent(url.pathname));
        assert.ok(requested === frontend || requested.startsWith(frontend + path.sep));
        const file =
          fs.existsSync(requested) && fs.statSync(requested).isFile()
            ? requested
            : path.join(frontend, 'index.html');
        const mime = {
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.html': 'text/html',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.woff2': 'font/woff2',
          '.ico': 'image/x-icon',
        };
        response.setHeader('Content-Type', mime[path.extname(file)] ?? 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-store');
        if (file.endsWith('index.html'))
          response.end(
            fs
              .readFileSync(file, 'utf8')
              .replace('<head>', '<head><script>(' + mockWidget.toString() + ')()</script>'),
          );
        else response.end(fs.readFileSync(file));
      } catch {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end('{"code":"SYNTHETIC_RUNTIME_ERROR"}');
      }
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(4302, '127.0.0.1', resolve);
    });
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => faults.push(error.message));
    const fill = async (label, value) => page.getByLabel(label, { exact: true }).fill(value);
    const check = (action) =>
      page
        .locator('[data-mock-action="' + action + '"]')
        .getByRole('button', { name: 'Complete synthetic check' })
        .click();
    const signup = 'signup-' + suffix + '@example.test';
    await page.goto(origin + '/register');
    await fill('Display name', 'Synthetic security review');
    await fill('Email address', signup);
    await fill('Password', PASSWORD);
    await fill('Confirm password', PASSWORD);
    const create = page.getByRole('button', { name: 'Create account', exact: true });
    assert.equal(await create.isDisabled(), true);
    await check('register');
    await create.click();
    await page.locator('.feedback.success').waitFor();
    assert.ok(await h.users.byEmail(signup));
    cases.push('required registration and committed pending account');
    await page.goto(origin + '/forgot-password');
    await fill('Email address', email);
    await check('forgot');
    await page.getByRole('button', { name: 'Send reset link', exact: true }).click();
    await page.locator('.feedback.success').waitFor();
    cases.push('password recovery with fresh proof');
    await page.goto(origin + '/verify-email');
    await fill('Need a fresh verification link?', signup);
    await check('resend');
    await page.getByRole('button', { name: 'Resend verification email', exact: true }).click();
    await page.locator('.feedback.success').waitFor();
    assert.ok(tokenFrom(h.mail.messages.at(-1)));
    cases.push('verification resend with fresh proof');
    await page.goto(origin + '/login');
    await fill('Email address', email);
    await fill('Password', PASSWORD);
    assert.equal(
      await page.getByRole('button', { name: 'Sign in', exact: true }).isEnabled(),
      true,
    );
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.locator('pq-shell').waitFor();
    await page.goto(origin + '/dashboard');
    await page.locator('pq-dashboard').waitFor();
    await page.goto(origin + '/app/friends');
    await page.locator('pq-friends').waitFor();
    cases.push('unchallenged password login, research dashboard and social reads');
    await page.getByRole('button', { name: 'Open account menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.getByRole('heading', { name: 'Welcome back.' }).waitFor();
    const googleContext = await browser.newContext();
    await googleContext.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const google = await googleContext.newPage();
    await google.goto(origin + '/login');
    await google
      .locator('[data-mock-action="google"]')
      .getByRole('button', { name: 'Complete synthetic check' })
      .click();
    await google.getByRole('button', { name: 'Continue with Google', exact: true }).click();
    await google.waitForURL((url) => !['/login', '/auth/complete'].includes(url.pathname));
    assert.ok(provider.exchangeCount > 0);
    cases.push('challenged Google initiation and actual local OIDC exchange');
    await googleContext.close();
    // Exhaust only this owned synthetic quota row, then restore its exact value.
    const admission = h.app.get(AbuseRepository);
    const emailKey = 'email-day:' + h.clock.now().toISOString().slice(0, 10);
    const emailBaseline = await admission.records.findOne({ _id: emailKey });
    try {
      await admission.records.updateOne(
        { _id: emailKey },
        { $set: { total: settings.security.email.daily } },
      );
      await page.goto(origin + '/forgot-password');
      await fill('Email address', email);
      await check('forgot');
      await page.getByRole('button', { name: 'Send reset link', exact: true }).click();
      await page
        .getByRole('alert')
        .filter({ hasText: 'Email delivery is temporarily limited' })
        .first()
        .waitFor();
      cases.push('email capacity feedback without session loss or live delivery');
    } finally {
      await admission.records.updateOne(
        { _id: emailKey },
        { $set: { total: emailBaseline.total } },
      );
    }
    await page.goto(origin + '/register');
    await fill('Display name', 'Limited signup');
    await fill('Email address', 'limited-' + suffix + '@example.test');
    await fill('Password', PASSWORD);
    await fill('Confirm password', PASSWORD);
    await check('register');
    await page
      .locator('[data-mock-action="register"]')
      .getByRole('button', { name: 'Expire check', exact: true })
      .click();
    await page.getByRole('alert').filter({ hasText: 'The security check expired.' }).waitFor();
    assert.equal(await create.isDisabled(), true);
    await page.getByRole('button', { name: 'Retry security check' }).click();
    await check('register');
    await page
      .locator('[data-mock-action="register"]')
      .getByRole('button', { name: 'Fail check', exact: true })
      .click();
    await page.getByRole('button', { name: 'Retry security check' }).click();
    await check('register');
    const key = 'admissions:' + h.clock.now().toISOString().slice(0, 10),
      originalLimit = settings.security.registrationDaily;
    settings.security.registrationDaily = (await admission.records.findOne({ _id: key })).total;
    await create.click();
    await page.getByRole('alert').filter({ hasText: 'midnight UTC' }).first().waitFor();
    settings.security.registrationDaily = originalLimit;
    cases.push('expiry/failure recovery and admission capacity feedback');
    for (const theme of ['dark', 'light']) {
      if ((await page.locator('html').getAttribute('data-theme')) !== theme) {
        // Exercise keyboard activation; error toasts can temporarily cover the
        // pointer target and expire between a count and a dismissal click.
        await page.getByRole('switch', { name: 'Dark theme' }).focus();
        await page.keyboard.press('Space');
      }
      await page
        .locator('[data-mock-theme="' + theme + '"]')
        .first()
        .waitFor();
      for (const width of [1366, 390]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        );
        assert.ok(await page.locator('pq-security-challenge').first().isVisible());
      }
    }
    assert.deepEqual(faults, []);
    cases.push('dark/light desktop/mobile mock layout and no page errors');
    await browser.close();
    browser = undefined;
    fs.mkdirSync(directory, { recursive: true });
    privateFiles.privateDirectory(directory);
    privateFiles.write(path.join(directory, 'phase-c-' + suffix + '.private.json'), {
      cases,
      backend: 3102,
      frontend: 4302,
      mocks: true,
      productionRequests: 0,
    });
    if (keep) {
      h.clock.now = () => new Date();
      fs.writeFileSync(
        path.join(directory, 'ACCEPTANCE-' + suffix + '.private.md'),
        '# Feature 4.2 synthetic acceptance\n\nApp: ' +
          origin +
          '\nBackend: http://localhost:3102/api/health\n\nEmail: ' +
          email +
          '\nFriend account: ' +
          friend +
          '\nPassword: ' +
          PASSWORD +
          '\n\nTurnstile and Google are LOCAL MOCKS; select Complete synthetic check for the chosen action. Expire/Fail buttons exercise recovery. Email remains in memory; no live delivery. Existing research/acceptance runtimes are unchanged.\n\nRuntime PID: ' +
          process.pid +
          ' (stop only this owned process). It uses a newly owned UUID test database, never an existing research database. Restart by rerunning the focused case with --acceptance; this creates a fresh isolated namespace. Do not place secrets in this guide or copy production sessions.\n',
      );
      privateFiles.write(path.join(directory, 'runtime-' + suffix + '.private.json'), {
        pid: process.pid,
        database: h.env.AUTH_MONGODB_URI,
        owner: h.env.AUTH_TEST_OWNER,
        environment: h.env,
      });
      retained = true;
      console.log(
        JSON.stringify({
          pass: cases.length,
          cases,
          acceptance: origin,
          health: 'http://localhost:3102/api/health',
          guide: '.artifacts/security-acceptance/ACCEPTANCE-' + suffix + '.private.md',
        }),
      );
      for (const signal of ['SIGINT', 'SIGTERM'])
        process.once(
          signal,
          () =>
            void Promise.all([
              new Promise((resolve) => server.close(resolve)),
              h.app.close(),
              provider.close(),
            ]).then(() => process.exit(0)),
        );
    } else console.log(JSON.stringify({ pass: cases.length, cases }));
  } finally {
    if (browser) await browser.close();
    if (!retained) {
      if (server) await new Promise((resolve) => server.close(resolve));
      if (h) await h.close();
      await provider.close();
    }
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

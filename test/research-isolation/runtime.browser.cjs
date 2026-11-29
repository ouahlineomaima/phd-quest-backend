const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { launchBrowser } = require('../safety/browser.cjs');
const { harness, PASSWORD, tokenFrom } = require('../auth/helpers.cjs');

test(
  'unchanged original application: read-only desktop/mobile smoke in both themes',
  { timeout: 180000 },
  async (t) => {
    const browser = await launchBrowser();
    t.after(() => browser.close());
    for (const width of [1440, 390])
      for (const theme of ['dark', 'light'])
        await t.test(width + 'px ' + theme, async () => {
          const context = await browser.newContext({ viewport: { width, height: 900 } });
          try {
            // Hard read-only boundary: no original API write can leave this context.
            await context.route('**/*', (route) =>
              ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())
                ? route.continue()
                : route.abort('blockedbyclient'),
            );
            await context.addInitScript(
              (theme) => globalThis.localStorage.setItem('phd-quest-theme', theme),
              theme,
            );
            const page = await context.newPage();
            for (const path of [
              '/dashboard',
              '/weekly-plan',
              '/roadmap',
              '/goals',
              '/skills',
              '/focus',
            ]) {
              const response = await page.goto('http://localhost:4200' + path, {
                waitUntil: 'networkidle',
              });
              assert.equal(response.status(), 200);
              await page.locator('main').waitFor({ state: 'visible' });
              assert.ok(
                await page
                  .locator('main')
                  .innerText()
                  .then((value) => value.trim().length > 10),
              );
              const layout = await page.evaluate(() => ({
                width: globalThis.innerWidth,
                scroll: globalThis.document.documentElement.scrollWidth,
                theme: globalThis.document.documentElement.dataset.theme,
              }));
              assert.equal(layout.theme, theme);
              assert.ok(
                layout.scroll <= layout.width + 2,
                path + ' horizontal overflow: ' + JSON.stringify(layout),
              );
            }
          } finally {
            await context.close();
          }
        });
  },
);

test(
  'real browser cookies, CSRF, CORS and timer continuity against an owned authenticated HTTP runtime',
  { timeout: 180000 },
  async (t) => {
    const reservation = net.createServer();
    await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
    const port = reservation.address().port;
    await new Promise((resolve) => reservation.close(resolve));
    const origin = 'http://127.0.0.1:' + port;
    const h = await harness(
      {
        AUTH_PORT: String(port),
        AUTH_PUBLIC_ORIGIN: origin,
        AUTH_RATE_SESSION_IP: '1000',
        AUTH_RATE_SESSION_ACCOUNT: '1000',
      },
      [],
      undefined,
      port,
    );
    t.after(() => h.close());
    const browser = await launchBrowser();
    t.after(() => browser.close());
    const context = await browser.newContext();
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(h.base + '/api/health');
    const request = (path, body, csrf, method) =>
      page.evaluate(
        async ({ path, body, csrf, method }) => {
          const r = await fetch('/api' + path, {
            method: method ?? (body === undefined ? 'GET' : 'POST'),
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-PhDQ-Auth': '1',
              ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
          return { status: r.status, body: await r.json() };
        },
        { path, body, csrf, method },
      );
    const ok = (r, status = 200) => {
      assert.equal(r.status, status, JSON.stringify(r.body));
      return r.body;
    };
    let flow = ok(await request('/auth/flow', {})).csrfToken;
    const credentials = { email: 'browser-researcher@example.test', password: PASSWORD };
    ok(
      await request(
        '/auth/register',
        { ...credentials, displayName: 'Synthetic Browser', passwordConfirmation: PASSWORD },
        flow,
      ),
      202,
    );
    ok(await request('/auth/email/verify', { token: tokenFrom(h.mail.messages.at(-1)) }, flow));
    let csrf = ok(await request('/auth/login', credentials, flow)).csrfToken;
    const cookies = await context.cookies();
    const session = cookies.find((c) => c.name.includes('session'));
    assert.ok(session.httpOnly);
    assert.equal(session.sameSite, 'Lax');
    assert.equal(session.path, '/');
    assert.equal(ok(await request('/research/initialization')).state, 'not_requested');
    assert.equal((await request('/research/initialization', {})).status, 403);
    ok(await request('/research/initialization', {}, csrf), 201);
    const attack = await context.newPage();
    await attack.route('**/*', (route) => {
      const r = route.request(),
        url = new URL(r.url());
      return ['3000', '4200'].includes(url.port) && !['GET', 'HEAD', 'OPTIONS'].includes(r.method())
        ? route.abort('blockedbyclient')
        : route.continue();
    });
    await attack.goto('http://localhost:4200/dashboard', { waitUntil: 'networkidle' });
    const rejected = await attack.evaluate(
      async ({ origin, csrf }) => {
        try {
          await fetch(origin + '/api/goals', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-PhDQ-Auth': '1',
              'X-CSRF-Token': csrf,
            },
            body: JSON.stringify({ title: 'Cross-origin forbidden', scope: 'research' }),
          });
          return false;
        } catch {
          return true;
        }
      },
      { origin, csrf },
    );
    assert.equal(rejected, true);
    assert.deepEqual(ok(await request('/goals')), []);
    await attack.close();
    const timer = ok(
      await request(
        '/focus-sessions/start',
        {
          sessionId: randomUUID(),
          ownerId: randomUUID(),
          mode: 'stopwatch',
          kind: 'focus',
          targetSeconds: null,
          taskRef: null,
        },
        csrf,
      ),
      201,
    );
    ok(await request('/auth/logout', {}, csrf));
    assert.equal((await request('/focus-sessions/current')).status, 401);
    flow = ok(await request('/auth/flow', {})).csrfToken;
    csrf = ok(await request('/auth/login', credentials, flow)).csrfToken;
    assert.ok(csrf);
    const recovered = ok(await request('/focus-sessions/current'));
    assert.equal(recovered.sessionId, timer.sessionId);
    assert.equal(recovered.state, 'running');
  },
);

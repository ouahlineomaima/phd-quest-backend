/* Standalone focused browser workload; writes only a newly reserved disposable database. */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const { randomUUID } = require('node:crypto');
const { getConnectionToken } = require('@nestjs/mongoose');
const { reserveDatabase, releaseDatabase } = require('../safety/owned-database.cjs');
const { environment, Client, verified, PASSWORD } = require('./helpers.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const { ApplicationClock } = require('../../dist-auth/common/application-clock');
const {
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const { launchBrowser } = require('../safety/browser.cjs');
const site = 'http://localhost:4301',
  origin = 'http://localhost:3199';
const uri =
  'mongodb://127.0.0.1:27017/phd_quest_auth_test_' +
  randomUUID().replaceAll('-', '') +
  '?replicaSet=rs0&directConnection=true&monitorCommands=true';
let instant = Date.now(),
  owner,
  app,
  browser,
  base,
  db,
  stage = 'setup',
  fault = null,
  slowCsrf = false;
const clock = new AuthClock();
clock.now = () => new Date(instant);
const log = [],
  commands = [],
  pending = new Set(),
  active = {},
  maximum = {};
const report = { baseline: { frontend: 'a161741', backend: 'cf95c71' }, cases: [] };
function counts(rows) {
  const out = {};
  for (const r of rows) {
    const key =
      r.method + ' ' + r.path.replace(/[a-f0-9]{8}-[a-f0-9-]{27,}/gi, ':id') + ' ' + r.status;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
async function drain() {
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 15));
    if (!pending.size) {
      await new Promise((r) => setTimeout(r, 40));
      if (!pending.size) return;
    }
  }
  throw Error('Synthetic requests did not settle');
}
async function page(label, email, context, unsupported = false) {
  const shared = !!context;
  context ??= await browser.newContext({ viewport: { width: 1366, height: 900 } });
  if (unsupported)
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
      Object.defineProperty(globalThis, 'BroadcastChannel', {
        value: undefined,
        configurable: true,
      });
    });
  const p = await context.newPage();
  p.setDefaultTimeout(12000);
  if (!shared) await p.clock.install({ time: new Date(instant) });
  p.on('dialog', (d) => d.accept());
  await p.route('**/*', async (route) => {
    const request = route.request(),
      u = new URL(request.url());
    if (u.origin !== site) {
      await route.abort();
      return;
    }
    if (!u.pathname.startsWith('/api/')) {
      await route.continue();
      return;
    }
    const work = (async () => {
      const key = label + u.pathname;
      active[key] = (active[key] ?? 0) + 1;
      maximum[key] = Math.max(maximum[key] ?? 0, active[key]);
      try {
        if (slowCsrf && u.pathname === '/api/auth/csrf')
          await new Promise((r) => setTimeout(r, 200));
        if (fault && (!fault.path || u.pathname === fault.path)) {
          log.push({
            label,
            method: request.method(),
            path: u.pathname,
            status: fault.status,
            at: instant,
          });
          if (fault.status === 'network') await route.abort('internetdisconnected');
          else
            await route.fulfill({
              status: fault.status,
              headers: {
                'content-type': 'application/json',
                ...(fault.status === 429 ? { 'Retry-After': '60' } : { 'Retry-After': '2' }),
              },
              body: JSON.stringify({
                code: fault.status === 429 ? 'AUTH_RATE_LIMITED' : 'SERVICE_WARMING',
                details: {
                  retryAfterSeconds: fault.status === 429 ? 60 : 2,
                  rateLimitScope: fault.scope ?? 'read',
                  limitedBy: 'account',
                },
              }),
            });
          return;
        }
        const headers = { ...(await request.allHeaders()) };
        if (headers.origin) headers.origin = origin;
        delete headers.host;
        const response = await route.fetch({
          url: base + u.pathname + u.search,
          headers,
          timeout: 15000,
        });
        const limited = response.status() === 429 ? (await response.json()).details : undefined;
        log.push({
          label,
          method: request.method(),
          path: u.pathname,
          status: response.status(),
          at: instant,
          ...(limited ? { limited } : {}),
        });
        await route.fulfill({ response });
      } finally {
        active[key]--;
      }
    })();
    pending.add(work);
    try {
      await work;
    } finally {
      pending.delete(work);
    }
  });
  await p.goto(site + (shared ? '/app/dashboard' : '/login'));
  if (!shared) {
    await p.getByLabel('Email address', { exact: true }).fill(email);
    await p.locator('#password').fill(PASSWORD);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await p.waitForURL(/\/app/);
  if (shared) {
    for (let i = 0; i < 3; i++) {
      await p.clock.runFor(100);
      await drain();
      await p.waitForLoadState('networkidle');
    }
  }
  await p.getByRole('link', { name: 'Dashboard', exact: true }).first().waitFor();
  await p.waitForLoadState('networkidle');
  await drain();
  if (!shared) await p.clock.pauseAt(await p.evaluate(() => Date.now() + 1000));
  return { page: p, context, label };
}
async function advance(tabs, ms = 15000) {
  instant += ms;
  for (const t of tabs.filter((t, i) => tabs.findIndex((x) => x.context === t.context) === i))
    await t.page.clock.fastForward(ms);
  await drain();
}
async function sample(name, tabs, seconds) {
  stage = name;
  const at = log.length,
    dc = commands.length;
  for (let ms = 0; ms < seconds * 1000; ms += 15000)
    await advance(tabs, Math.min(15000, seconds * 1000 - ms));
  const rows = log.slice(at),
    ops = commands.slice(dc);
  const result = {
    name,
    seconds,
    total: rows.length,
    requests: counts(rows),
    databaseCommands: ops.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {}),
    unexpected429: rows.filter((x) => x.status === 429).length,
  };
  report.cases.push(result);
  fs.writeFileSync(
    path.resolve('.artifacts/auth-hotfix/workload.partial.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(result));
  return result;
}
async function nav(t, name, selector) {
  await t.page.getByRole('link', { name, exact: true }).first().click();
  await t.page.locator(selector).waitFor();
  await t.page.clock.runFor(100);
  await drain();
}
async function close(tabs) {
  for (const t of tabs) await t.page.unrouteAll({ behavior: 'ignoreErrors' });
  for (const c of new Set(tabs.map((t) => t.context))) await c.close();
  await drain();
}
async function tabSwitchAcceptance(email, client) {
  const before = process.argv.includes('--expect-tab-switch-blocker');
  stage = before ? 'tab-switch-before' : 'tab-switch-after';
  const a = await page('switch-a', email);
  const renderReload = async () => {
    await a.page.waitForLoadState('networkidle');
    for (let i = 0; i < 10; i++) {
      await a.page.clock.runFor(100);
      await drain();
      if (await a.page.getByRole('button', { name: 'Resume', exact: true }).isVisible()) return;
      if (new URL(a.page.url()).pathname === '/auth/access') return;
    }
  };
  await nav(a, 'Focus', 'pq-focus');
  await a.page.getByRole('button', { name: 'Start focus', exact: true }).click();
  await drain();
  await advance([a], 17000);
  await a.page.getByRole('button', { name: 'Pause', exact: true }).click();
  await drain();
  const b = await page('switch-b', email, a.context);
  await nav(b, 'Focus', 'pq-focus');
  const begin = log.length;
  for (let i = 0; i < 20; i++) {
    for (const tab of [a, b]) {
      await tab.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await advance([a, b], 2000);
      await tab.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
      });
      await tab.page.clock.runFor(100);
      await drain();
    }
  }
  const rows = log.slice(begin);
  const result = {
    mode: stage,
    returns: 40,
    csrf: rows.filter((r) => r.path === '/api/auth/csrf').length,
    limits: rows.filter((r) => r.status === 429),
    counters: await db
      .collection('auth_rate_limits')
      .find(
        { groups: { $exists: true } },
        { projection: { _id: 0, windowStart: 1, groups: 1, count: 1 } },
      )
      .toArray(),
  };
  await a.page.reload();
  await renderReload();
  result.reloadPath = new URL(a.page.url()).pathname;
  if (before) {
    assert.ok(result.csrf >= 23);
    assert.ok(
      result.limits.some(
        (r) => r.limited?.rateLimitScope === 'identity' && r.limited?.limitedBy === 'account',
      ),
    );
    assert.equal(result.reloadPath, '/auth/access');
    result.reloadRequests = log.slice(begin + rows.length);
  } else {
    assert.ok(result.csrf <= 2, JSON.stringify(result));
    assert.equal(result.limits.length, 0);
    assert.match(result.reloadPath, /^\/app/);
    await a.page.getByRole('button', { name: 'Resume', exact: true }).waitFor();
    const paused = await db.collection('focus_sessions').findOne({ state: 'paused' });
    assert.equal(paused.confirmedMilliseconds, 17000);
    await a.page.getByRole('button', { name: 'Resume', exact: true }).click();
    await drain();
    await advance([a, b], 3000);
    await a.page.getByRole('button', { name: 'Pause', exact: true }).click();
    await drain();
    await a.page.reload();
    await renderReload();
    await a.page.getByRole('button', { name: 'Resume', exact: true }).waitFor();
    assert.equal(
      (await db.collection('focus_sessions').findOne({ state: 'paused' })).confirmedMilliseconds,
      20000,
    );
    result.pausedReloadAndResume =
      'PASS: 17 seconds retained, explicit resume adds exactly 3 seconds';
    // Intentionally exhaust only this disposable account, never the acceptance fixtures.
    let limited;
    for (let n = 0; n < 31; n++) {
      const response = await client.request('/auth/csrf');
      if (response.status === 429) {
        limited = response;
        break;
      }
    }
    assert.equal(limited?.body.details.rateLimitScope, 'identity');
    const exhausted = log.length;
    await advance([a, b], 61000);
    await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await a.page.clock.runFor(100);
    await drain();
    assert.ok(log.slice(exhausted).some((r) => r.path === '/api/auth/csrf' && r.status === 429));
    assert.match(new URL(a.page.url()).pathname, /^\/app/);
    assert.equal(await a.page.locator('pq-shell').count(), 1);
    const cooling = log.length;
    for (let i = 0; i < 5; i++) {
      await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await a.page.clock.runFor(100);
      await drain();
    }
    assert.equal(log.slice(cooling).filter((r) => r.path === '/api/auth/csrf').length, 0);
    await advance([a, b], 300000);
    await a.page.clock.runFor(100);
    await drain();
    assert.ok(log.slice(cooling).some((r) => r.path === '/api/auth/csrf' && r.status === 200));
    assert.match(new URL(a.page.url()).pathname, /^\/app/);
    result.intentionalIdentityLimit =
      'PASS: authenticated shell retained; no cooldown probes; automatic recovery';
    result.recoveryRequests = counts(log.slice(exhausted));
    result.maximumConcurrentCsrf = Math.max(
      ...Object.entries(maximum)
        .filter(([key]) => key.endsWith('/api/auth/csrf'))
        .map(([, count]) => count),
    );
    assert.equal(result.maximumConcurrentCsrf, 1);
  }
  const file = path.resolve('.artifacts/auth-hotfix', stage + '-' + Date.now() + '.json');
  fs.writeFileSync(file, JSON.stringify(result, null, 2), { flag: 'wx' });
  console.log(JSON.stringify(result));
  await close([a, b]);
}
async function main() {
  if (process.argv.includes('--tab-switch-only'))
    instant = Math.floor(instant / 300000) * 300000 + 10000;
  owner = await reserveDatabase(uri);
  app = await createAuthApplication(
    environment({ AUTH_MONGODB_URI: uri, AUTH_TEST_OWNER: owner, AUTH_PUBLIC_ORIGIN: origin }),
    clock,
    false,
  );
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  app.get(ApplicationClock).now = () => new Date(instant);
  const connection = app.get(getConnectionToken());
  db = connection.db;
  connection.getClient().monitorCommands = true;
  connection.getClient().on('commandStarted', (event) => commands.push(event.commandName));
  await db.command({ ping: 1 });
  report.databaseCommandMonitoring = commands.length > 0;
  const c = new Client(base, origin),
    bClient = new Client(base, origin),
    mail = app.get(EMAIL_DELIVERY),
    email = 'sync-a-' + randomUUID() + '@example.test',
    other = 'sync-b-' + randomUUID() + '@example.test';
  await verified({ mail }, c, email);
  await c.request('/research/initialization/empty', {});
  await verified({ mail }, bClient, other);
  await bClient.request('/research/initialization/empty', {});
  browser = await launchBrowser();
  if (process.argv.includes('--tab-switch-only')) {
    await tabSwitchAcceptance(email, c);
    return;
  }
  let a;
  if (!process.argv.includes('--recovery-only') && !process.argv.includes('--auth-only')) {
    const initialAt = log.length;
    a = await page('hour', email);
    report.bootstrap = { total: log.length - initialAt, requests: counts(log.slice(initialAt)) };
    const hourStart = log.length;
    const idle = await sample('Visible idle, 15 minutes', [a], 900);
    assert.ok(idle.total <= 13);
    assert.equal(idle.unexpected429, 0);
    await nav(a, 'Focus', 'pq-focus');
    await a.page.getByRole('button', { name: 'Start focus', exact: true }).click();
    await drain();
    const running = await sample('Running Focus, 15 minutes', [a], 900);
    assert.equal(running.unexpected429, 0);
    await a.page.getByRole('button', { name: 'Pause', exact: true }).click();
    await drain();
    const paused = await sample('Paused Focus, 15 minutes', [a], 900);
    assert.ok(paused.total <= 22);
    assert.equal(paused.unexpected429, 0);
    await a.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hidden = await sample('Hidden paused tab, 15 minutes', [a], 900);
    assert.equal(hidden.total, 0);
    let record = await db.collection('focus_sessions').findOne({});
    assert.equal(record.state, 'paused');
    assert.equal(record.confirmedMilliseconds, 900000);
    report.representativeHour = {
      seconds: 3600,
      total: log.length - hourStart,
      requests: counts(log.slice(hourStart)),
      unexpected429: log.slice(hourStart).filter((r) => r.status === 429).length,
    };
    await a.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await a.page.clock.runFor(100);
    await drain();
    await a.page.getByRole('button', { name: 'Resume', exact: true }).click();
    await drain();
    await a.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await sample('Hidden running timer, two minutes', [a], 120);
    record = await db.collection('focus_sessions').findOne({});
    assert.equal(record.state, 'running');
    await a.page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await a.page.clock.runFor(100);
    await drain();
    await a.page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
    await a.page.getByRole('button', { name: 'Stop session', exact: true }).click();
    await drain();
    record = await db.collection('focus_sessions').findOne({});
    assert.equal(record.focusedSeconds, 1020);
    report.timerIntegrity =
      'PASS: 900s Focus +120s away; paused/hidden intervals excluded; explicit stop only';
    await close([a]);
    fs.writeFileSync(
      path.resolve('.artifacts/auth-hotfix/workload.hour.json'),
      JSON.stringify(report, null, 2),
    );
    if (process.argv.includes('--hour-only')) return;
  } else {
    Object.assign(
      report,
      JSON.parse(
        fs.readFileSync(path.resolve('.artifacts/auth-hotfix/workload.hour.json'), 'utf8'),
      ),
    );
  }
  if (!process.argv.includes('--auth-only')) {
    a = await page('leader', email);
    const sibling = await page('follower', email, a.context);
    const multi = await sample('Two visible same-account tabs, ten minutes', [a, sibling], 600);
    assert.ok(multi.total <= 12);
    assert.equal(multi.unexpected429, 0);
    stage = 'remote timer discovery';
    const remote = {
      sessionId: randomUUID(),
      ownerId: randomUUID(),
      kind: 'focus',
      mode: 'stopwatch',
      targetSeconds: null,
      taskRef: null,
    };
    const remoteStart = await c.request('/focus-sessions/start', remote);
    assert.equal(remoteStart.status, 201);
    let discoverySeconds = 0;
    for (let i = 0; i < 9; i++) {
      await advance([a, sibling]);
      discoverySeconds += 15;
      await a.page.clock.runFor(100);
      await drain();
      if (await sibling.page.locator('[aria-label="Return to active focus timer"]').count()) break;
    }
    assert.ok(discoverySeconds <= 135);
    assert.equal(await a.page.locator('[aria-label="Return to active focus timer"]').count(), 1);
    assert.equal(
      await sibling.page.locator('[aria-label="Return to active focus timer"]').count(),
      1,
    );
    const remoteStop = await c.request(
      '/focus-sessions/' + remote.sessionId + '/stop',
      { ownerId: remote.ownerId },
      { headers: { 'If-Match': JSON.stringify(remoteStart.body.editVersion) } },
    );
    assert.equal(remoteStop.status, 201);
    await advance([a, sibling], 30000);
    await a.page.clock.runFor(100);
    await drain();
    assert.equal(
      await sibling.page.locator('[aria-label="Return to active focus timer"]').count(),
      0,
    );
    report.remoteDiscovery = {
      seconds: discoverySeconds,
      bothTabsDiscovered: true,
      bothTabsClearedAfterExternalStop: true,
    };
    stage = 'overlapping lifecycle';
    await advance([a, sibling], 5000);
    let at = log.length;
    slowCsrf = true;
    await a.page.evaluate(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await a.page.clock.runFor(100);
    await drain();
    slowCsrf = false;
    report.overlapping = {
      requests: counts(log.slice(at)),
      maximumEquivalentCsrf: Math.max(
        ...Object.entries(maximum)
          .filter(([k]) => k.endsWith('/api/auth/csrf'))
          .map(([, v]) => v),
      ),
    };
    assert.equal(report.overlapping.maximumEquivalentCsrf, 1);
    stage = 'read cooldown';
    fault = { status: 429, path: '/api/focus-sessions/current', scope: 'read' };
    await advance([a, sibling], 120000);
    at = log.length;
    await advance([a, sibling], 15000);
    const blockedStart = log.length;
    await a.page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await a.page.clock.runFor(100);
    await drain();
    for (let i = 0; i < 2; i++) await advance([a, sibling], 15000);
    report.cooldown = {
      requestsBeforeExpiry: counts(log.slice(blockedStart)),
      statePreserved: (await a.page.locator('pq-shell').count()) === 1,
    };
    assert.equal(log.slice(blockedStart).filter((r) => !r.path.startsWith('/api/auth/')).length, 0);
    fault = null;
    await advance([a, sibling], 60000);
    assert.ok(
      log.slice(at).some((r) => r.path === '/api/focus-sessions/current' && r.status === 200),
    );
    await close([a, sibling]);
    a = await page('network', email);
    fault = { status: 'network', path: '/api/focus-sessions/current' };
    await advance([a], 120000);
    const outage = await sample('Temporary network interruption', [a], 60);
    assert.ok(outage.total <= 8);
    fault = null;
    await advance([a], 75000);
    assert.equal(await a.page.locator('pq-shell').count(), 1);
    fault = { status: 503, path: '/api/focus-sessions/current' };
    await advance([a], 120000);
    const unavailable = await sample('Temporary HTTP503', [a], 60);
    assert.ok(unavailable.total <= 8);
    fault = null;
    await advance([a], 75000);
    await close([a]);
    a = await page('fallback', email, null, true);
    const fallback = await sample('No browser coordination, ten minutes', [a], 600);
    assert.ok(fallback.total <= 9);
    await close([a]);
    fs.writeFileSync(
      path.resolve('.artifacts/auth-hotfix/workload.recovery.json'),
      JSON.stringify(report, null, 2),
    );
  } else {
    Object.assign(
      report,
      JSON.parse(
        fs.readFileSync(path.resolve('.artifacts/auth-hotfix/workload.partial.json'), 'utf8'),
      ),
    );
    report.cases = report.cases.filter((c) => c.name !== 'Different accounts sharing one IP');
  }
  a = await page('account-a', email);
  const second = await page('account-b', other);
  const accounts = await sample('Different accounts sharing one IP', [a, second], 300);
  assert.equal(accounts.unexpected429, 0);
  await nav(a, 'Goals', 'pq-goals');
  await nav(a, 'Focus', 'pq-focus');
  await nav(a, 'Dashboard', 'pq-dashboard');
  stage = 'revocation';
  await c.request('/auth/reauthenticate', { password: PASSWORD });
  assert.equal((await c.request('/auth/logout-all', {})).status, 200);
  await advance([a, second], 5000);
  await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await a.page.clock.runFor(100);
  await drain();
  await a.page.waitForURL(/\/login/);
  assert.equal(await second.page.locator('pq-shell').count(), 1);
  await a.page.getByLabel('Email address', { exact: true }).fill(other);
  await a.page.locator('#password').fill(PASSWORD);
  await a.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await a.page.waitForURL(/\/app/);
  await drain();
  await a.page.clock.runFor(100);
  await drain();
  await a.page.clock.runFor(100);
  assert.equal((await a.page.locator('pq-account-menu .email').textContent()).trim(), other);
  assert.equal((await bClient.request('/focus-sessions')).body.items.length, 0);
  await a.page.getByRole('button', { name: 'Open account menu', exact: true }).click();
  await a.page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await a.page.waitForURL(/\/login/);
  report.accountSwitch =
    'PASS: normal login to second account, no first-account Focus history, explicit sign-out';
  const otherUser = await db.collection('auth_users').findOne({ emailNormalized: other });
  await db
    .collection('auth_sessions')
    .updateMany({ userId: otherUser._id }, { $set: { idleExpiresAt: new Date(instant - 1) } });
  await advance([second], 5000);
  await second.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await second.page.clock.runFor(100);
  await drain();
  await second.page.clock.runFor(100);
  await drain();
  await second.page.waitForURL(/\/login/);
  report.expiration = 'PASS: expired synthetic sessions lose private access';
  report.revocation = 'PASS: revoked account loses access; independent account stays authenticated';
  await close([a, second]);
  report.result = 'PASS';
  report.productionRequests = 0;
  fs.writeFileSync(
    path.resolve('.artifacts/auth-hotfix/workload.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify({
      result: report.result,
      hour: report.representativeHour,
      overlapping: report.overlapping,
      timer: report.timerIntegrity,
      revocation: report.revocation,
    }),
  );
}
main()
  .catch((e) => {
    console.error(
      JSON.stringify({
        stage,
        pages: browser?.contexts().flatMap((c) => c.pages().map((p) => new URL(p.url()).pathname)),
        lastRequests: log.slice(-12),
        error: String(e.message).replaceAll(PASSWORD, '[synthetic-password]').slice(0, 1400),
      }),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    if (browser) {
      for (const c of browser.contexts()) {
        for (const p of c.pages()) await p.unrouteAll({ behavior: 'ignoreErrors' });
        await c.close();
      }
      await browser.close();
    }
    if (app) await app.close();
    if (owner) await releaseDatabase(uri);
  });

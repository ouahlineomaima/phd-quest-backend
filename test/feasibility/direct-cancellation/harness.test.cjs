const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { configuration, executionConfig, profile, LIMITS } = require('./settings.cjs');
const { createHarness } = require('./server.cjs');
const { createFixture } = require('./fixture.cjs');
const { classify } = require('./timing.cjs');
const { observe, RECEIPT_OFFSETS, Ledger, MATRIX, run } = require('./runner.cjs');
const { fingerprints, FILES } = require('./source.cjs');
const key = () => randomBytes(32).toString('hex');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function ownedServer(t, overrides = {}) {
  const clientKey = key(), controlKey = key(), config = { enabled: true, profile,
    apiOrigin: 'http://127.0.0.1', fixtureOrigin: profile.fixtureOrigin,
    expiresAt: Date.now() + 60000, clientKey, controlKey, limits: LIMITS, ...overrides };
  const h = createHarness(config, { audit() {} });
  await new Promise(resolve => h.server.listen(0, '127.0.0.1', resolve));
  config.apiOrigin = 'http://127.0.0.1:' + h.server.address().port;
  t.after(() => h.close());
  const call = async (route, options = {}) => fetch(config.apiOrigin + route, {
    redirect: 'error', signal: AbortSignal.timeout(2000), ...options });
  const control = (route, method = 'GET') => call(route, { method,
    headers: { Authorization: 'Bearer ' + controlKey, 'x-f6-boot-id': h.bootId } });
  const browser = { Origin: config.fixtureOrigin, Authorization: 'Bearer ' + clientKey };
  const preflight = (route, origin = config.fixtureOrigin, extra = {}) => call(route, { method: 'OPTIONS', headers: {
    Origin: origin, 'Access-Control-Request-Method': 'GET',
    'Access-Control-Request-Headers': 'authorization,last-event-id', ...extra } });
  return { h, config, call, control, browser, preflight };
}
test('disabled defaults and strict identities, keys, expiry, quota and approval guards', async () => {
  assert.equal(configuration({}).enabled, false);
  assert.throws(() => configuration({ AUTH_RATE_KEY: 'not-for-experiments' }), /APPLICATION_CONFIGURATION/);
  assert.throws(() => configuration({ F6_MONGODB_URI: 'not-for-experiments' }), /APPLICATION_CONFIGURATION/);
  assert.throws(() => configuration({ F6_DIRECT_ENABLED: 'yes' }), /ENABLE_FLAG/);
  const env = { F6_DIRECT_ENABLED: 'true', F6_DIRECT_RUN_ID: profile.runId,
    F6_DIRECT_API_ORIGIN: profile.apiOrigin, F6_DIRECT_FIXTURE_ORIGIN: profile.fixtureOrigin,
    F6_DIRECT_CLIENT_KEY: key(), F6_DIRECT_CONTROL_KEY: key(), F6_DIRECT_EXPIRES_AT: new Date(Date.now() + 1800000).toISOString() };
  assert.equal(configuration(env).enabled, true);
  for (const patch of [{ F6_DIRECT_RUN_ID: randomUUID() }, { F6_DIRECT_API_ORIGIN: 'https://phd-quest-api.onrender.com' },
    { F6_DIRECT_CONTROL_KEY: env.F6_DIRECT_CLIENT_KEY }, { F6_DIRECT_EXPIRES_AT: '2020-01-01T00:00:00.000Z' }])
    assert.throws(() => configuration({ ...env, ...patch }));
  assert.throws(() => executionConfig({}), /EXECUTION_NOT_APPROVED/);
  await assert.rejects(run({ HOSTED_EXECUTION_APPROVED: false }), /EXECUTION_NOT_APPROVED/);
  const config = { HOSTED_EXECUTION_APPROVED: true, runId: profile.runId, apiOrigin: profile.apiOrigin,
    fixtureOrigin: profile.fixtureOrigin, resourceConfirmed: true, quotasConfirmed: true, logsCollecting: true,
    noAutomaticCharges: true, serviceId: 'srv-synthetic', workspaceId: 'synthetic', backendCommit: 'a'.repeat(40),
    deploymentId: 'synthetic', remainingServiceHours: 1, remainingTransferMiB: 10, remainingPipelineMinutes: 1,
    clientKey: env.F6_DIRECT_CLIENT_KEY, controlKey: env.F6_DIRECT_CONTROL_KEY, expiresAt: env.F6_DIRECT_EXPIRES_AT };
  assert.equal(executionConfig(config).runId, profile.runId);
  assert.throws(() => executionConfig({ ...config, remainingServiceHours: 0 }), /QUOTA/);
  assert.throws(() => executionConfig({ ...config, expiresAt: new Date(Date.now() + 599000).toISOString() }), /TEN_MINUTES/);
});
test('two-receipt schedule conservatively proves PASS/FAIL and preserves ambiguity/forced classification', async () => {
  assert.deepEqual(RECEIPT_OFFSETS, [1500, 5100]); assert.equal(MATRIX.length, 6);
  const bootId = randomUUID(), caseId = randomUUID();
  for (const scenario of ['natural', 'open', 'forced', 'uncertain']) {
    let now = 1000, calls = 0;
    const result = await observe({ caseId, a: 990, b: 1000, bootId,
      now: () => now, sleep: async ms => { now += Math.max(0, ms); },
      get: async () => { calls++; now += scenario === 'uncertain' ? 4000 : 100;
        return { bootId, active: scenario === 'open' ? 1 : 0, record: { bootId, caseId,
          open: scenario === 'open', reason: 'client-disconnect', forced: scenario === 'forced', fault: false } }; } });
    assert.equal(result.result, scenario === 'natural' ? 'PASS' : scenario === 'open' ? 'FAIL' : 'UNVERIFIED');
    assert.ok(calls <= 2); if (scenario === 'open') assert.equal(calls, 2);
  }
  assert.equal(classify({ a: 0, b: 1, bootId, snapshots: [{ sent: 2, received: 5000,
    bootId, active: 0, record: { bootId, open: false, reason: 'client-disconnect' } }] }), 'PASS');
  assert.equal(classify({ a: 0, b: 1, bootId, snapshots: [{ sent: 2, received: 5001,
    bootId, active: 0, record: { bootId, open: false, reason: 'client-disconnect' } }] }), 'UNVERIFIED');
});
test('CORS and authoritative accounting include preflights, denials, unknown requests and role separation', async t => {
  const f = await ownedServer(t);
  const allowed = await f.preflight('/probe'); assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), profile.fixtureOrigin);
  assert.equal(allowed.headers.get('access-control-allow-credentials'), null);
  assert.match(allowed.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal(allowed.headers.get('access-control-max-age'), '0');
  assert.equal((await f.preflight('/probe', 'http://127.0.0.1:19081')).status, 403);
  assert.equal((await f.preflight('/probe', undefined, { 'Access-Control-Request-Headers': 'x-phdq-proxy-secret' })).status, 403);
  assert.equal((await f.call('/probe', { headers: { Origin: profile.fixtureOrigin } })).status, 401);
  assert.equal((await f.call('/probe', { headers: { ...f.browser, Authorization: 'Bearer ' + f.config.controlKey } })).status, 401);
  assert.equal((await f.call('/ready', { headers: f.browser })).status, 401);
  assert.equal((await f.call('/unknown')).status, 401);
  const body = await (await f.control('/control/metrics')).json();
  assert.equal(body.stats.requests, 8); assert.equal(body.stats.preflights, 3);
  assert.equal(body.stats.streams, 0); assert.equal(body.active, 0);
  assert.equal(body.stats.reservedBytes, 8 * LIMITS.requestBytes);
  assert.ok(body.stats.unexpected > 0); assert.equal(body.stats.originDenied, 1);
});
test('natural loopback stream cancellation releases the synthetic slot; duplicates and nested streams reject', async t => {
  const f = await ownedServer(t), caseId = randomUUID(), route = '/stream?caseId=' + caseId + '&cadence=quiet';
  await f.preflight(route);
  const request = http.get(f.config.apiOrigin + route, { headers: f.browser });
  const response = await new Promise(resolve => request.once('response', resolve));
  const first = await new Promise(resolve => response.once('data', resolve));
  assert.match(first.toString(), /"preflight":true/);
  assert.equal((await f.call(route, { headers: f.browser })).status, 409);
  assert.equal((await f.call('/stream?caseId=' + randomUUID() + '&cadence=quiet', { headers: f.browser })).status, 429);
  request.destroy(); response.destroy();
  for (let n = 0; n < 50 && f.h.records.get(caseId).open; n++) await wait(10);
  const body = await (await f.control('/control/metrics?caseId=' + caseId)).json();
  assert.equal(body.active, 0); assert.equal(body.record.open, false);
  assert.equal(body.record.reason, 'client-disconnect'); assert.equal(body.record.forced, false);
  assert.equal(body.stats.streams, 1);
});
test('fixed-expiry cleanup is forced and cannot count as natural cancellation', async t => {
  const f = await ownedServer(t, { expiresAt: Date.now() + 150 }), caseId = randomUUID();
  const response = await f.call('/stream?caseId=' + caseId + '&cadence=quiet', { headers: f.browser });
  const reader = response.body.getReader(); await reader.read();
  await wait(180); await reader.cancel().catch(() => {});
  const body = await (await f.control('/control/metrics?caseId=' + caseId)).json();
  assert.equal(body.active, 0); assert.equal(body.record.forced, true);
  assert.equal(classify({ a: 0, b: 0, bootId: f.h.bootId, snapshots: [{ ...body, sent: 1, received: 2 }] }), 'UNVERIFIED');
});
test('reserved stop, byte reservation, six-stream ceiling and stale-boot stop guards', async t => {
  const f = await ownedServer(t);
  f.h.stats.streams = 6; // Exercise the cap without six extra live fixtures.
  assert.equal((await f.call('/stream?caseId=' + randomUUID() + '&cadence=quiet', { headers: f.browser })).status, 429);
  const bad = await f.call('/control/stop', { method: 'POST', headers: { Authorization: 'Bearer ' + f.config.controlKey, 'x-f6-boot-id': randomUUID() } });
  assert.equal(bad.status, 409); assert.equal(f.h.stats.halted, false);
  f.h.stats.requests = 59; f.h.stats.reservedBytes = 59 * LIMITS.requestBytes;
  const stop = await (await f.control('/control/stop', 'POST')).json();
  assert.equal(stop.halted, true); assert.equal(stop.stats.requests, 60);
  assert.equal(stop.stats.reservedBytes, 983040); assert.equal(stop.active, 0);
  assert.equal((await f.control('/ready')).status, 429);
  const l = Object.create(Ledger.prototype); Object.assign(l, { requests: 59, streams: 6, started: performance.now(), record() {} });
  assert.throws(() => l.reserve(), /RESERVATION/); l.reserve(1, false, true); assert.equal(l.requests, 60);
});
test('source isolation, byte-identical classifier and inert browser controls', () => {
  assert.deepEqual(fs.readFileSync(path.join(__dirname, 'timing.cjs')),
    fs.readFileSync(path.join(__dirname, '../hosted-cancellation/timing.cjs')));
  assert.equal(fingerprints().files.length, FILES.length);
  for (const file of ['server.cjs', 'runner.cjs', 'fixture.cjs']) {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
    assert.doesNotMatch(source, /require\(['"](?:mongoose|mongodb|@nestjs|\.\.\/.*(?:src|dist))/);
  }
  const client = fs.readFileSync(path.join(__dirname, 'client.js'), 'utf8');
  assert.doesNotMatch(client, /localStorage|sessionStorage|addEventListener\(['"](?:pagehide|unload)/);
  assert.match(client, /credentials: 'omit'/); assert.match(client, /mode: 'cors'/);
  assert.match(client, /Authorization: 'Bearer ' \+ key/);
});
test('installed browser generates actual loopback CORS preflights and safely rejects wrong origin/missing bearer', async t => {
  const f = await ownedServer(t), fixture = await createFixture({ port: 0, apiOrigin: f.config.apiOrigin, localTest: true });
  f.config.fixtureOrigin = fixture.origin;
  t.after(() => fixture.close());
  const { launchBrowser } = require('../../safety/browser.cjs');
  const browser = await launchBrowser(); t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(fixture.origin); await page.evaluate(k => window.directFixture.configure(k), f.config.clientKey);
  assert.equal(f.h.stats.requests, 0, 'fixture page is inert');
  const probe = await page.evaluate(() => window.directFixture.probe());
  assert.equal(probe.status, 200); assert.equal(probe.user, 'synthetic-user'); assert.equal(probe.retryAfter, '1');
  const denied = await page.evaluate(() => window.directFixture.probe({ omitBearer: true })); assert.equal(denied.status, 401);
  const wrong = await context.newPage(); await wrong.goto(fixture.wrongOrigin);
  await wrong.evaluate(k => window.directFixture.configure(k), f.config.clientKey);
  assert.deepEqual(await wrong.evaluate(() => window.directFixture.probe()), { blocked: true });
  assert.equal(f.h.stats.requests, 5); assert.equal(f.h.stats.preflights, 3);
  assert.equal(f.h.stats.preflightAllowed, 2); assert.equal(f.h.stats.originDenied, 1);
  assert.equal(f.h.stats.bearerDenied, 1); assert.equal(f.h.stats.streams, 0);
});

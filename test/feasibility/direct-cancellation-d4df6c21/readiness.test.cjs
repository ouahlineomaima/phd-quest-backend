const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { profile, LIMITS } = require('./settings.cjs');
const { createHarness } = require('./server.cjs');
const { Ledger, readControlResponse, trustedReady, PRIVATE_ROOT } = require('./runner.cjs');
const { COUNTERS, DIAGNOSTIC_BYTES, validateCounts } = require('./readiness.cjs');
const validationRoot = path.join(PRIVATE_ROOT, 'local-validation');
fs.mkdirSync(validationRoot, { recursive: true });
function ledger() {
  const dir = fs.mkdtempSync(path.join(validationRoot, 'readiness-local-'));
  const file = path.join(dir, 'evidence.jsonl');
  const l = new Ledger(file);
  l.reserve();
  return { l, file, rows: () => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse) };
}
const goodStats = () => Object.fromEntries(COUNTERS.map(name => [name,
  name === 'requests' ? 1 : name === 'reservedBytes' ? LIMITS.requestBytes : 0]));
function goodBody() {
  return { runId: profile.runId, bootId: '11111111-1111-4111-8111-111111111111',
    enabled: true, active: 0, stats: { ...goodStats(), halted: false },
    expiresAt: Date.now() + 1200000, node: profile.node, commit: null, bundleSha256: 'synthetic-bundle' };
}
const context = () => ({ phase: 'readiness', runId: profile.runId, expectedRequests: 1 });
const expected = b => ({ node: profile.node, expiry: b.expiresAt, commit: b.commit, bundle: b.bundleSha256 });
async function owned(t) {
  // Fixed loopback-only fixture tokens, not new hosted experiment credentials.
  const config = { enabled: true, profile, apiOrigin: 'http://127.0.0.1',
    fixtureOrigin: 'http://localhost:19081', expiresAt: Date.now() + 1200000,
    clientKey: '1'.repeat(64), controlKey: '2'.repeat(64), limits: LIMITS };
  const h = createHarness(config, { audit() {} });
  await new Promise(resolve => h.server.listen(0, '127.0.0.1', resolve));
  config.apiOrigin = 'http://127.0.0.1:' + h.server.address().port;
  t.after(() => h.close());
  let requests = 0;
  return { h, config, get requests() { return requests; },
    request(route) { requests++; return fetch(config.apiOrigin + route, { redirect: 'error',
      headers: { Authorization: 'Bearer ' + config.controlKey,
        ...(route === '/ready' ? {} : { 'x-f6-boot-id': h.bootId }) }, signal: AbortSignal.timeout(2000) }); } };
}

test('actual fresh loopback readiness uses parser, reservation, strict validation and trusted assignment', async t => {
  const f = await owned(t), out = ledger();
  const body = await readControlResponse(await f.request('/ready'), out.l, context());
  assert.equal(body.stats.requests, 1);
  assert.equal(body.stats.reservedBytes, 16384);
  assert.equal(body.stats.bodyBytes, 0, 'serialized statistics exclude the current response body');
  assert.ok(f.h.stats.bodyBytes > 0, 'live accounting includes the body after serialization');
  const boot = trustedReady(body, out.l, { node: profile.node, expiry: f.config.expiresAt,
    commit: process.env.RENDER_GIT_COMMIT || null, bundle: f.h.bundle.bundleSha256 });
  assert.equal(boot, f.h.bootId);
  assert.equal(f.requests, 1); assert.equal(f.h.stats.requests, 1);
  assert.equal(out.rows().filter(row => row.stage === 'control.rejected').length, 0);
});

test('prior traffic rejects with one retained diagnostic, no retry and no trusted boot assignment', async t => {
  const f = await owned(t), out = ledger();
  assert.equal((await f.request('/unknown')).status, 404);
  let boot;
  await assert.rejects(async () => {
    const body = await readControlResponse(await f.request('/ready'), out.l, context());
    boot = trustedReady(body, out.l, expected(body));
  }, /AUTHORITATIVE_BUDGET_OR_UNEXPECTED_REQUEST/);
  assert.equal(boot, undefined); assert.equal(f.requests, 2); assert.equal(f.h.stats.streams, 0);
  assert.equal(f.h.stats.halted, false);
  const rows = out.rows().filter(row => row.stage === 'control.rejected');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].phase, 'readiness'); assert.equal(rows[0].expected.controllerRequests, 1);
  assert.equal(rows[0].expected.authoritativeRequests, 1);
  assert.equal(rows[0].counters.requests, 2);
  assert.equal(rows[0].counters.unexpected, 2); // Unknown route and its final route-denial branch.
  assert.ok(rows[0].failedPredicates.includes('requests.withinReservation'));
  assert.ok(rows[0].failedPredicates.includes('requests.expected'));
  assert.ok(rows[0].failedPredicates.includes('unexpected.zero'));
});

test('all numeric counters and Boolean flags reject malformed values with named predicates', () => {
  let assertions = 0;
  for (const name of COUNTERS) for (const value of [-1, 0.5, NaN, Infinity, '1', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    const body = goodBody(); body.stats[name] = value;
    const rows = [], l = { requests: 1, record: row => rows.push(row) };
    assert.throws(() => validateCounts(body, l, false, context()), /AUTHORITATIVE_BUDGET/);
    assert.equal(rows.length, 1);
    assert.ok(rows[0].failedPredicates.includes(name + '.nonnegativeInteger'));
    assert.equal(Object.hasOwn(rows[0].counters, name), false);
    assertions++;
  }
  for (const value of [undefined, null, 0, 1, 'false']) {
    const body = goodBody(), rows = []; body.stats.halted = value;
    assert.throws(() => validateCounts(body, { requests: 1, record: row => rows.push(row) }, false, context()));
    assert.ok(rows[0].failedPredicates.includes('halted.boolean'));
    assert.equal(Object.hasOwn(rows[0].flags, 'halted'), false);
  }
  const body = goodBody(), rows = []; body.enabled = 'true'; body.active = -1;
  assert.throws(() => validateCounts(body, { requests: 1, record: row => rows.push(row) }, false, context()));
  assert.ok(rows[0].failedPredicates.includes('enabled.boolean'));
  assert.ok(rows[0].failedPredicates.includes('active.nonnegativeInteger'));
  assert.equal(assertions, 72);
});

test('each budget, unexpected, halted and expected-count predicate stays fail-closed', () => {
  const cases = [
    ['requests.withinReservation', b => { b.stats.requests = 2; }, 1, 2],
    ['requests.withinLimit', b => { b.stats.requests = 61; }, 61, 61],
    ['requests.expected', () => {}, 1, 0],
    ['reservedBytes.withinLimit', b => { b.stats.reservedBytes = LIMITS.bytes + 1; }, 1, 1],
    ['bodyBytes.withinReservation', b => { b.stats.bodyBytes = 16385; }, 1, 1],
    ['unexpected.zero', b => { b.stats.unexpected = 1; }, 1, 1],
    ['halted.allowed', b => { b.stats.halted = true; }, 1, 1],
  ];
  for (const [predicate, change, requests, expectedRequests] of cases) {
    const body = goodBody(), rows = []; change(body);
    assert.throws(() => validateCounts(body, { requests, record: row => rows.push(row) }, false,
      { ...context(), expectedRequests }));
    assert.equal(rows.length, 1); assert.ok(rows[0].failedPredicates.includes(predicate));
  }
  const stop = goodBody(); stop.stats.halted = true;
  validateCounts(stop, { requests: 1, record() { assert.fail('valid stop should not reject'); } }, true,
    { phase: 'stop', expectedRequests: 1 });
});

test('rejection records retain only valid allowlisted data and fit the independent byte bound', () => {
  const sensitive = 'DO_NOT_RETAIN_SYNTHETIC_HEADER_OR_BODY_MARKER';
  const body = goodBody(); body.stats.requests = sensitive;
  body.stats.Authorization = sensitive; body.extra = sensitive.repeat(10000);
  body.headers = { Authorization: sensitive, Cookie: sensitive };
  const out = ledger();
  assert.throws(() => validateCounts(body, out.l, false, { ...context(), phase: sensitive, expectedRequests: sensitive }));
  const record = out.rows().at(-1), text = JSON.stringify(record) + '\n';
  assert.equal(record.stage, 'control.rejected'); assert.equal(record.phase, 'unknown');
  assert.doesNotMatch(text, /DO_NOT_RETAIN|Authorization|Cookie|headers|extra/);
  assert.equal(Object.hasOwn(record.counters, 'requests'), false);
  assert.equal(Object.hasOwn(record.expected, 'authoritativeRequests'), false);
  assert.ok(Buffer.byteLength(text) <= DIAGNOSTIC_BYTES);
  assert.equal(record.bodyByteSnapshot, 'before-current-response-body');
  assert.equal(out.rows().filter(row => row.stage === 'control.rejected').length, 1);
  const max = goodBody(); for (const name of COUNTERS) max.stats[name] = Number.MAX_SAFE_INTEGER;
  let maxRecord;
  assert.throws(() => validateCounts(max, { requests: 1, record: row => { maxRecord = row; } }, false, context()));
  assert.ok(Buffer.byteLength(JSON.stringify(maxRecord) + '\n') <= DIAGNOSTIC_BYTES);
});

test('I/O and evidence-limit failures stop after one persistence attempt without raw fallback', () => {
  const bad = goodBody(); bad.stats.unexpected = 1;
  const out = ledger(), before = fs.readFileSync(out.file);
  out.l.size = LIMITS.evidenceBytes - 65536 - 1;
  let calls = 0; const original = out.l.record.bind(out.l);
  out.l.record = row => { calls++; original(row); };
  assert.throws(() => validateCounts(bad, out.l, false, context()), /^Error: DIAGNOSTIC_PERSISTENCE_FAILED$/);
  assert.equal(calls, 1); assert.deepEqual(fs.readFileSync(out.file), before);
  const l = new Ledger(path.dirname(out.file)); l.requests = 1;
  assert.throws(() => validateCounts(bad, l, false, context()), /^Error: DIAGNOSTIC_PERSISTENCE_FAILED$/);
});

test('parser and identity rejections persist safely; runtime rejection never assigns a trusted boot', async () => {
  for (const response of [new Response('INVALID_JSON_DO_NOT_RETAIN', { headers: { 'Content-Type': 'application/json' } }),
    new Response('x'.repeat(4097), { headers: { 'Content-Type': 'application/json' } })]) {
    const out = ledger();
    await assert.rejects(readControlResponse(response, out.l, context()), /CONTROL_RESPONSE_INVALID|CONTROL_BODY_LIMIT/);
    const record = out.rows().at(-1);
    assert.deepEqual(record.failedPredicates, ['response.httpJson']);
    assert.doesNotMatch(JSON.stringify(record), /INVALID_JSON_DO_NOT_RETAIN/);
  }
  for (const mutation of [b => { b.runId = 'foreign-run'; }, b => { b.bootId = 'invalid'; },
    b => { b.node = 'wrong'; }, b => { b.enabled = false; }]) {
    const body = goodBody(), originalExpected = expected(body), out = ledger(); mutation(body);
    let boot;
    await assert.rejects(async () => {
      const parsed = await readControlResponse(new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' } }), out.l, context());
      boot = trustedReady(parsed, out.l, originalExpected);
    });
    assert.equal(boot, undefined);
    assert.equal(out.rows().filter(row => row.stage === 'control.rejected').length, 1);
  }
});

test('actual rejected readiness with failed diagnostics does not retry, stop remotely or assign boot', async t => {
  const f = await owned(t); await f.request('/unknown');
  let boot, writes = 0;
  const l = { requests: 1, record() { writes++; throw Error('UNSAFE_FS_ERROR_DETAIL'); } };
  await assert.rejects(async () => {
    const body = await readControlResponse(await f.request('/ready'), l, context());
    boot = trustedReady(body, l, expected(body));
  }, /^Error: DIAGNOSTIC_PERSISTENCE_FAILED$/);
  assert.equal(boot, undefined); assert.equal(writes, 1);
  assert.equal(f.requests, 2); assert.equal(f.h.stats.requests, 2);
  assert.equal(f.h.stats.streams, 0); assert.equal(f.h.stats.halted, false);
});

test('fresh package identity preserves inherited budgets, timing and closed lineage', () => {
  assert.equal(profile.preparationOnly, false);
  assert.equal(profile.runId, 'd4df6c21-4076-49e6-ba4c-cb272ca8c1aa');
  assert.equal(profile.closedParentRunId, '957ebd06-2e68-4fa1-83ee-0a3bfc1bc158');
  assert.equal(PRIVATE_ROOT, path.resolve(__dirname, '../../../.artifacts/feature-6-direct/d4df6c21'));
  assert.notEqual(PRIVATE_ROOT, path.resolve(__dirname, '../../../.artifacts/feature-6-direct/957ebd06'));
  assert.deepEqual(fs.readFileSync(path.join(__dirname, 'timing.cjs')),
    fs.readFileSync(path.join(__dirname, '../direct-cancellation/timing.cjs')));
  assert.deepEqual(LIMITS, require('../direct-cancellation/settings.cjs').LIMITS);
});

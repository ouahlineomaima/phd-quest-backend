const test = require('node:test'),
  assert = require('node:assert/strict');
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { configuration, profile, origins, LIMITS } = require('./config.cjs');
const { createHarness } = require('./server.cjs');
const { classify } = require('./timing.cjs');
const { executionConfig, Ledger, sanitizeRecord, execute, firstFrame } = require('./runner.cjs');
const env = () => ({
  F6_CANCEL_ENABLED: 'true',
  F6_CANCEL_RUN_ID: profile.runId,
  F6_CANCEL_PUBLIC_ORIGIN: origins().publicOrigin,
  F6_CANCEL_API_ORIGIN: origins().apiOrigin,
  F6_CANCEL_EXPIRES_AT: new Date(Date.now() + 1800000).toISOString(),
  F6_CANCEL_EDGE_KEY: randomBytes(32).toString('hex'),
  F6_CANCEL_CONTROL_KEY: randomBytes(32).toString('hex'),
});
async function fixture(t, overrides = {}) {
  const config = { ...configuration(env()), ...overrides },
    logs = [];
  const h = createHarness(config, { audit: (row) => logs.push(row) });
  await new Promise((resolve) => h.server.listen(0, '127.0.0.1', resolve));
  t.after(() => h.close());
  const request = (route, headers = {}, method = 'GET') =>
    new Promise((resolve, reject) => {
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port: h.server.address().port,
          path: route,
          method,
          headers: {
            Host: new URL(config.apiOrigin).host,
            Authorization: 'Bearer ' + config.keys?.CONTROL,
            ...headers,
          },
        },
        resolve,
      );
      r.on('error', reject);
      r.end();
    });
  const json = async (route, headers, method) => {
    const r = await request(route, headers, method);
    let text = '';
    for await (const part of r) text += part;
    return { status: r.statusCode, body: text ? JSON.parse(text) : null };
  };
  return { h, config, logs, request, json };
}
test('configuration defaults off and rejects unsafe identities, secrets, expiry and application settings', () => {
  assert.equal(configuration({}).enabled, false);
  assert.equal(LIMITS.cadenceMs, 15000);
  assert.equal(LIMITS.cleanupMs, 5000);
  for (const patch of [
    { F6_CANCEL_ENABLED: 'yes' },
    { F6_CANCEL_RUN_ID: randomUUID() },
    { F6_CANCEL_PUBLIC_ORIGIN: 'https://phd-quest.pages.dev' },
    { F6_CANCEL_API_ORIGIN: 'https://phd-quest-api.onrender.com' },
    { F6_CANCEL_EXPIRES_AT: new Date(Date.now() + 7200000).toISOString() },
    { AUTH_DATABASE_ID: 'forbidden' },
  ])
    assert.throws(() => configuration({ ...env(), ...patch }));
  const e = env();
  e.F6_CANCEL_CONTROL_KEY = e.F6_CANCEL_EDGE_KEY;
  assert.throws(() => configuration(e));
});
test('five-second classification uses causal brackets and rejects forced, faulted or ambiguous evidence', () => {
  const make = (patch = {}) => ({
    a: 0,
    b: 20,
    bootId: 'boot',
    snapshots: [
      {
        sent: 1500,
        received: 2000,
        bootId: 'boot',
        active: 0,
        record: {
          bootId: 'boot',
          open: false,
          reason: 'client-disconnect',
          forced: false,
          fault: false,
        },
        ...patch,
      },
    ],
  });
  assert.equal(classify(make()), 'PASS');
  assert.equal(classify(make({ received: 5000 })), 'PASS');
  assert.equal(classify(make({ received: 5001 })), 'UNVERIFIED');
  assert.equal(
    classify(
      make({ sent: 5020, received: 5100, active: 1, record: { bootId: 'boot', open: true } }),
    ),
    'FAIL',
  );
  assert.equal(
    classify(
      make({ sent: 5019, received: 5100, active: 1, record: { bootId: 'boot', open: true } }),
    ),
    'UNVERIFIED',
  );
  for (const patch of [{ forced: true }, { fault: true }, { bootId: 'other' }])
    assert.equal(
      classify(
        make({ record: { bootId: 'boot', open: false, reason: 'client-disconnect', ...patch } }),
      ),
      'UNVERIFIED',
    );
  assert.equal(classify({ ...make(), b: -1 }), 'UNVERIFIED');
});
test('runner refuses disabled approval before network or browser work', async () => {
  const original = global.fetch;
  let calls = 0;
  global.fetch = () => {
    calls++;
    throw Error('Must not run');
  };
  try {
    await assert.rejects(
      execute({ HOSTED_EXECUTION_APPROVED: false }, 'unused'),
      /EXECUTION_NOT_APPROVED/,
    );
    assert.equal(calls, 0);
  } finally {
    global.fetch = original;
  }
  assert.throws(() => executionConfig({ HOSTED_EXECUTION_APPROVED: true }), /IDENTITY_MISMATCH/);
});
test('direct readiness accepts split frames and rejects missing or oversized frames', async () => {
  const encoder = new TextEncoder();
  let chunks = ['data: {"ready":', 'true}\n\n'];
  const reader = {
    read: async () =>
      chunks.length ? { value: encoder.encode(chunks.shift()), done: false } : { done: true },
  };
  assert.deepEqual(await firstFrame(reader, new AbortController()), { ready: true });
  await assert.rejects(firstFrame(reader, new AbortController()), /READINESS_MISSING/);
  chunks = ['x'.repeat(1025)];
  await assert.rejects(firstFrame(reader, new AbortController()), /FRAME_CEILING/);
});
test('run ledger bounds requests, streams, transfer and total duration with a stop reserve', () => {
  const root = path.resolve(
    __dirname,
    '../../../.artifacts/feature-6-cancellation/local-checks',
    randomUUID(),
  );
  fs.mkdirSync(root, { recursive: true });
  const l = new Ledger(path.join(root, 'ledger.jsonl'));
  for (let i = 0; i < 14; i++) l.reserve('pages', true);
  assert.throws(() => l.reserve('pages', true), /STREAM_CEILING/);
  l.functions = 60;
  assert.throws(() => l.reserve('pages'), /FUNCTION_REQUEST_CEILING/);
  l.render = 119;
  assert.throws(() => l.reserve('render'), /RENDER_REQUEST_CEILING/);
  l.reserve('render', false, true);
  assert.equal(l.render, 120);
  l.render = 0;
  l.bytes = LIMITS.bytes;
  assert.throws(() => l.reserve('render'), /TRANSFER_CEILING/);
  const late = new Ledger(path.join(root, 'late.jsonl'), performance.now() - 46 * 60000);
  assert.throws(() => late.reserve('render'), /MEASUREMENT_DEADLINE/);
});
test('tail sanitizer discards headers, credentials, URLs and other run records', () => {
  const row = sanitizeRecord({
    runId: profile.runId,
    caseId: randomUUID(),
    stage: 'edge.incoming.abort',
    elapsedMs: 4,
    authorization: 'secret',
    headers: { cookie: 'secret' },
    url: 'https://secret',
  });
  assert.deepEqual(Object.keys(row).sort(), ['caseId', 'elapsedMs', 'runId', 'stage']);
  assert.equal(sanitizeRecord({ runId: 'other', stage: 'edge.incoming' }), null);
});
test('disabled server never admits streams and host/cookie guards still apply', async (t) => {
  const f = await fixture(t, { enabled: false });
  assert.equal((await f.json('/ready')).body.enabled, false);
  assert.equal((await f.json('/api/events/stream')).status, 503);
  assert.equal((await f.json('/ready', { Host: 'phd-quest-api.onrender.com' })).status, 403);
  assert.equal((await f.json('/ready', { Cookie: 'forbidden' })).status, 403);
});
test('synthetic lifecycle reserves a single slot, prevents duplicates and separates natural from forced cleanup', async (t) => {
  const f = await fixture(t, { limits: { ...LIMITS, quietMs: 120 } });
  const id = randomUUID(),
    route = '/control/direct-stream?caseId=' + id + '&cadence=quiet';
  const r = await f.request(route, { 'x-request-id': id });
  await new Promise((resolve) => r.once('data', resolve));
  assert.equal(f.h.records.get(id).open, true);
  assert.equal((await f.json(route, { 'x-request-id': id })).status, 409);
  const other = randomUUID();
  assert.equal(
    (
      await f.json('/control/direct-stream?caseId=' + other + '&cadence=quiet', {
        'x-request-id': other,
      })
    ).status,
    429,
  );
  r.destroy();
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(f.h.records.get(id).open, false);
  assert.equal(f.h.records.get(id).forced, false);
  const forced = randomUUID();
  const expiry = await f.request('/control/direct-stream?caseId=' + forced + '&cadence=quiet', {
    'x-request-id': forced,
  });
  expiry.on('error', () => {});
  expiry.resume();
  await new Promise((resolve) => expiry.once('close', resolve));
  assert.equal(f.h.records.get(forced).forced, true);
  assert.equal(f.h.records.get(forced).reason, 'safety-expiry');
  const metrics = await f.json('/control/metrics?caseId=' + forced);
  assert.equal(metrics.body.active, 0);
  assert.equal(metrics.body.record.forced, true);
});
test('admission, budget, expiry and boot-bound global stop fail closed', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.json('/control/metrics', { Authorization: 'Bearer wrong' })).status, 403);
  assert.equal(
    (await f.json('/control/metrics', { Origin: 'https://wrong.pages.dev' })).status,
    403,
  );
  assert.equal(
    (await f.json('/control/stop', { 'x-f6-boot-id': randomUUID() }, 'POST')).status,
    409,
  );
  assert.equal(
    (await f.json('/control/stop', { 'x-f6-boot-id': f.h.bootId }, 'POST')).body.halted,
    true,
  );
  const id = randomUUID();
  assert.equal(
    (await f.json('/control/direct-stream?caseId=' + id + '&cadence=quiet', { 'x-request-id': id }))
      .status,
    503,
  );
  const expired = await fixture(t, { expiresAt: Date.now() - 1 });
  assert.equal((await expired.json('/ready')).body.enabled, false);
  const cap = await fixture(t, { limits: { ...LIMITS, requests: 1 } });
  assert.equal((await cap.json('/ready')).status, 200);
  assert.equal((await cap.json('/ready')).status, 429);
});

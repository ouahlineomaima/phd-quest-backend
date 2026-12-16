const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  { randomBytes, randomUUID } = require('node:crypto');
const { configuration, authorize, profile, LIMITS } = require('./config.cjs');
const { createHarness } = require('./server.cjs');
const { Store } = require('./store.cjs');
const { executionConfig } = require('./runner.cjs');
const keys = Object.fromEntries(
  ['F6_EDGE_KEY', 'F6_CLIENT_KEY_A', 'F6_CLIENT_KEY_B', 'F6_CONTROL_KEY'].map((key) => [
    key,
    randomBytes(32).toString('hex'),
  ]),
);
const env = () => ({
  ...keys,
  F6_EXPERIMENT_ENABLED: 'true',
  F6_RUN_ID: profile.runId,
  F6_DB_NAME: profile.database,
  F6_ATLAS_HOST: 'f6-experiment.example.mongodb.net',
  F6_MONGODB_URI:
    'mongodb+srv://' +
    profile.databaseUser +
    ':synthetic@f6-experiment.example.mongodb.net/' +
    profile.database +
    '?retryWrites=true&w=majority',
  F6_PUBLIC_ORIGIN: 'https://' + profile.pages + '.pages.dev',
});
test('enabled config is pinned; wrong run/namespace/host/options/application flags fail closed', () => {
  assert.equal(configuration({}).enabled, false);
  assert.equal(configuration(env()).database, profile.database);
  const invalid = [
    { F6_RUN_ID: randomUUID() },
    { F6_DB_NAME: 'phd_quest_auth_production' },
    { F6_ATLAS_HOST: 'production.example.mongodb.net' },
    { F6_MONGODB_URI: env().F6_MONGODB_URI + '&tls=false' },
    { AUTH_MONGODB_URI: 'forbidden' },
    { F6_PUBLIC_ORIGIN: 'https://phd-quest.pages.dev' },
    { F6_CONTROL_KEY: keys.F6_CLIENT_KEY_A },
    { F6_EXPERIMENT_ENABLED: 'yes' },
  ];
  for (const changed of invalid) assert.throws(() => configuration({ ...env(), ...changed }));
});
test('edge, control, audience keys and browser origin are independent', () => {
  const config = configuration(env()),
    header = { 'x-f6-edge-key': keys.F6_EDGE_KEY, authorization: 'Bearer ' + keys.F6_CLIENT_KEY_A };
  assert.equal(authorize(header, config), 'a');
  assert.equal(authorize(header, config, true), null);
  assert.equal(authorize({ ...header, 'x-f6-edge-key': 'x' }, config), null);
  assert.equal(authorize({ ...header, 'x-f6-edge-key': 'é'.repeat(64) }, config), null);
  assert.equal(authorize({ ...header, authorization: keys.F6_CLIENT_KEY_A }, config), null);
  assert.equal(authorize({ ...header, origin: 'https://phd-quest.pages.dev' }, config), null);
  assert.equal(
    authorize({ ...header, authorization: 'Bearer ' + keys.F6_CONTROL_KEY }, config, true),
    'control',
  );
});
test('disabled listener needs no DB; application routes and controls are unavailable', async () => {
  const fixture = await createHarness(configuration({}), null);
  try {
    await new Promise((resolve) => fixture.server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + fixture.server.address().port;
    assert.equal((await fetch(base + '/api/f6/ready')).status, 200);
    assert.equal((await fetch(base + '/api/auth/me')).status, 404);
    assert.equal((await fetch(base + '/api/f6/control', { method: 'POST' })).status, 503);
  } finally {
    await fixture.close();
  }
});
test('runner cannot execute hosted traffic before private approval', () => {
  const file = path.resolve(
    __dirname,
    '../../../.artifacts/feature-6-hosted',
    profile.run8,
    'config.private.json',
  );
  assert.throws(
    () => executionConfig(file, () => JSON.stringify({ HOSTED_EXECUTION_APPROVED: false })),
    /HOSTED_EXECUTION_NOT_APPROVED/,
  );
});
test('caps match approved ceilings; standalone entry has no application imports', () => {
  assert.equal(LIMITS.requests, 200);
  assert.equal(LIMITS.streams, 2);
  assert.equal(LIMITS.bytes, 32 * 1024 * 1024);
  assert.equal(LIMITS.events, 1000);
  assert.equal(LIMITS.lifetimeMs, 10800000);
  const source = fs.readFileSync(path.join(__dirname, 'server.cjs'), 'utf8');
  assert.doesNotMatch(source, /dist-auth|auth-main|start-production|\.env\.auth/);
});
test('parallel named controls cannot start while durable admission is pending', async () => {
  const { EventEmitter } = require('node:events');
  let release, entered;
  const gate = new Promise((resolve) => {
      release = resolve;
    }),
    started = new Promise((resolve) => {
      entered = resolve;
    });
  const store = {
    available: () => true,
    admit: async () => true,
    bus: new EventEmitter(),
    close: async () => {},
    beginScenario: async () => {
      entered();
      await gate;
      return false;
    },
  };
  const config = configuration(env()),
    fixture = await createHarness(config, store);
  try {
    await new Promise((resolve) => fixture.server.listen(0, '127.0.0.1', resolve));
    const url = 'http://127.0.0.1:' + fixture.server.address().port + '/api/f6/control';
    const post = (scenario) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: config.publicOrigin,
          'x-f6-edge-key': keys.F6_EDGE_KEY,
          Authorization: 'Bearer ' + keys.F6_CONTROL_KEY,
        },
        body: JSON.stringify({ scenario }),
      });
    const first = post('events');
    await started;
    assert.equal((await post('atlas')).status, 409);
    release();
    assert.equal((await first).status, 409);
  } finally {
    release();
    await fixture.close();
  }
});
test('owner marker is checked before any DDL/write; every transactional collection is precreated', async () => {
  const refused = new Store({ uri: 'mongodb://127.0.0.1:1/not-used', database: 'not-used' });
  let ddl = 0;
  refused.client = {
    connect: async () => {},
    db: () => ({
      collection: () => ({ findOne: async () => null }),
      createCollection: async () => ddl++,
    }),
  };
  await assert.rejects(refused.open(), /OWNER_MARKER_MISMATCH/);
  assert.equal(ddl, 0);
  const created = [],
    good = new Store({ uri: 'mongodb://127.0.0.1:1/not-used', database: 'not-used' });
  const collection = {
    createIndex: async () => {},
    updateOne: async () => {},
    findOne: async (query) =>
      query._id === 'feature-6.1-b'
        ? { runId: profile.runId }
        : { runId: profile.runId, expiresAt: new Date(Date.now() + 10000) },
  };
  good.client = {
    connect: async () => {},
    db: () => ({
      collection: () => collection,
      createCollection: async (name) => created.push(name),
    }),
  };
  good.storage = async () => ({ status: 'STUB_ONLY' });
  await good.open();
  assert.deepEqual(created.sort(), [
    'f6_due',
    'f6_entities',
    'f6_events',
    'f6_receipts',
    'f6_state',
  ]);
});
test('enabled HTTP adapter rejects unrelated inputs and closes a cancelled native stream', async () => {
  const { EventEmitter } = require('node:events');
  let admit = true,
    released = 0;
  const store = {
    available: () => true,
    admit: async () => admit,
    bus: new EventEmitter(),
    validCursor: async () => true,
    reserve: async () => ({}),
    release: async () => released++,
    readEvents: async () => [],
    close: async () => {},
    halt: async () => {
      store.stopped = true;
    },
    limits: { expiresAt: new Date(Date.now() + 200000) },
    f6_state: { findOneAndUpdate: async () => null },
    safeError: () => ({ stage: 'stub' }),
  };
  const config = configuration(env()),
    fixture = await createHarness(config, store);
  try {
    await new Promise((resolve) => fixture.server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + fixture.server.address().port;
    const headers = {
      'x-f6-edge-key': keys.F6_EDGE_KEY,
      Authorization: 'Bearer ' + keys.F6_CLIENT_KEY_A,
    };
    assert.equal(
      (
        await fetch(base + '/api/f6/stream', {
          headers: { ...headers, 'last-event-id': profile.run8 + ':b:1' },
        })
      ).status,
      403,
    );
    assert.equal((await fetch(base + '/api/f6/stream?mode=other', { headers })).status, 400);
    assert.equal(
      (
        await fetch(base + '/api/f6/stream', {
          headers: { ...headers, Origin: 'https://phd-quest.pages.dev' },
        })
      ).status,
      403,
    );
    const response = await fetch(base + '/api/f6/stream', { headers }),
      reader = response.body.getReader();
    assert.equal(response.status, 200);
    assert.match(new TextDecoder().decode((await reader.read()).value), /event: ready/);
    await reader.cancel();
    for (let n = 0; n < 30 && !released; n++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(released, 1);
    admit = false;
    assert.equal((await fetch(base + '/api/f6/stream', { headers })).status, 429);
    admit = true;
    const stopped = await fetch(base + '/api/f6/control', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: config.publicOrigin,
        'x-f6-edge-key': keys.F6_EDGE_KEY,
        Authorization: 'Bearer ' + keys.F6_CONTROL_KEY,
      },
      body: JSON.stringify({ scenario: 'stop' }),
    });
    assert.equal(stopped.status, 200);
    assert.equal(store.stopped, true);
    assert.equal((await fetch(base + '/api/f6/stream', { headers })).status, 503);
  } finally {
    await fixture.close();
  }
});

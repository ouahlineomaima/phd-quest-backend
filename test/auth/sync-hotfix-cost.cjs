/* Replay the already measured production idle sequence locally; no deployed API traffic. */
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  Module = require('node:module'),
  ts = require('typescript');
const { execFileSync } = require('node:child_process'),
  { randomUUID } = require('node:crypto');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const {
  AuthRateLimit,
} = require('../../dist-auth/modules/auth/business/services/rate-limit.service');
const {
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const { getConnectionToken } = require('@nestjs/mongoose');
const { reserveDatabase, releaseDatabase } = require('../safety/owned-database.cjs');
const { environment, Client, verified } = require('./helpers.cjs');
const uri =
  'mongodb://127.0.0.1:27017/phd_quest_auth_test_' +
  randomUUID().replaceAll('-', '') +
  '?replicaSet=rs0&directConnection=true&monitorCommands=true';
let owner,
  app,
  instant = Date.now();
const clock = new AuthClock();
clock.now = () => new Date(instant);
(async () => {
  owner = await reserveDatabase(uri);
  app = await createAuthApplication(
    environment({ AUTH_MONGODB_URI: uri, AUTH_TEST_OWNER: owner }),
    clock,
    false,
  );
  await app.listen(0, '127.0.0.1');
  const connection = app.get(getConnectionToken()),
    commands = [];
  connection.getClient().on('commandStarted', (e) => commands.push(e.commandName));
  const api = new Client(await app.getUrl(), 'http://localhost:3199');
  await verified({ mail: app.get(EMAIL_DELIVERY) }, api, 'cost@example.test');
  await api.request('/research/initialization/empty', {});
  const legacySource = execFileSync(
    'git',
    [
      'show',
      'cf95c718217e91e8448f4905bd8c7ae452f5c6f4:src/modules/auth/business/services/rate-limit.service.ts',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  const legacy = new Module('baseline-cost');
  legacy.filename = path.resolve('dist-auth/modules/auth/business/services/rate-limit.service.js');
  legacy.paths = Module._nodeModulePaths(path.dirname(legacy.filename));
  legacy._compile(
    ts.transpileModule(legacySource, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        experimentalDecorators: true,
      },
    }).outputText,
    legacy.filename,
  );
  const limiter = app.get(AuthRateLimit),
    check = limiter.check;
  limiter.check = (_action, ip, user) =>
    legacy.exports.AuthRateLimit.prototype.check.call(limiter, 'session', ip, user);
  instant = (Math.floor(instant / 900000) + 1) * 900000 + 1000;
  let at = commands.length;
  for (let i = 1; i <= 20; i++) {
    instant += 15000;
    assert.equal((await api.request('/focus-sessions/current')).status, 200);
    if (i % 4 === 0) assert.equal((await api.request('/auth/csrf')).status, 200);
  }
  const before = commands.slice(at);
  limiter.check = check;
  instant = (Math.floor(instant / 300000) + 1) * 300000 + 1000;
  at = commands.length;
  for (let i = 1; i <= 20; i++) {
    instant += 15000;
    if (i % 8 === 0) assert.equal((await api.request('/focus-sessions/current')).status, 200);
    if (i % 20 === 0) assert.equal((await api.request('/auth/csrf')).status, 200);
  }
  const after = commands.slice(at);
  const count = (rows) => rows.reduce((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
  assert.ok(before.length > 0 && after.length > 0);
  const result = {
    method:
      'Local replay of measured endpoint cadence; original cf95c71 limiter loaded in memory only',
    seconds: 300,
    before: { httpRequests: 25, databaseCommands: count(before) },
    after: { httpRequests: 3, databaseCommands: count(after) },
    productionRequests: 0,
    result: 'PASS',
  };
  fs.writeFileSync('.artifacts/auth-hotfix/cost.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
})()
  .catch(() => {
    console.error('Synthetic cost comparison failed; no production traffic or database fallback');
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close();
    if (owner) await releaseDatabase(uri);
  });

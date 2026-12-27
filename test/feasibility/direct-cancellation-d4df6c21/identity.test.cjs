const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { configuration, executionConfig, profile, LIMITS } = require('./settings.cjs');
const { verify } = require('./source.cjs');
const parent = require('../direct-cancellation-successor/run.public.json');
const env = () => ({ F6_DIRECT_ENABLED: 'false', F6_DIRECT_RUN_ID: profile.runId,
  F6_DIRECT_API_ORIGIN: profile.apiOrigin, F6_DIRECT_FIXTURE_ORIGIN: profile.fixtureOrigin,
  F6_DIRECT_CLIENT_KEY: '1'.repeat(64), F6_DIRECT_CONTROL_KEY: '2'.repeat(64), F6_DIRECT_EXPIRES_AT: '' });

test('identity-only default-off configuration rejects historical and wrong-origin exports', () => {
  assert.equal(configuration({}).enabled, false);
  assert.equal(configuration(env()).enabled, false);
  for (const patch of [{ F6_DIRECT_RUN_ID: parent.runId }, { F6_DIRECT_API_ORIGIN: parent.apiOrigin },
    { F6_DIRECT_FIXTURE_ORIGIN: 'http://localhost:4200' },
    { F6_DIRECT_API_ORIGIN: 'https://phd-quest-api.onrender.com' }])
    assert.throws(() => configuration({ ...env(), ...patch }), /IDENTITY_MISMATCH/);
  assert.throws(() => configuration({ ...env(), F6_CANCEL_RUN_ID: parent.runId }), /APPLICATION_CONFIGURATION_FORBIDDEN/);
  const active = { ...env(), F6_DIRECT_ENABLED: 'true', F6_DIRECT_EXPIRES_AT: new Date(Date.now() + 1800000).toISOString() };
  assert.equal(configuration(active).enabled, true); // Pure validation, never starts a server.
  assert.throws(() => configuration({ ...active, F6_DIRECT_RUN_ID: parent.runId }), /IDENTITY_MISMATCH/);
  assert.throws(() => configuration({ ...active, F6_DIRECT_EXPIRES_AT: '' }), /FIXED_EXPIRY_REQUIRED/);
});

test('identity-only approval validator denies historical, incomplete and disabled configurations', () => {
  assert.throws(() => executionConfig({ HOSTED_EXECUTION_APPROVED: false }), /EXECUTION_NOT_APPROVED/);
  const c = { HOSTED_EXECUTION_APPROVED: true, runId: profile.runId, apiOrigin: profile.apiOrigin,
    fixtureOrigin: profile.fixtureOrigin, resourceConfirmed: true, quotasConfirmed: true, logsCollecting: true,
    noAutomaticCharges: true, serviceId: 'srv-fixture', workspaceId: 'tea-fixture', deploymentId: 'dep-fixture',
    backendCommit: 'c'.repeat(40), clientKey: '1'.repeat(64), controlKey: '2'.repeat(64),
    remainingServiceHours: 1, remainingTransferMiB: 10, remainingPipelineMinutes: 1,
    expiresAt: new Date(Date.now() + 1800000).toISOString() };
  assert.equal(executionConfig(c).runId, profile.runId);
  assert.throws(() => executionConfig({ ...c, runId: parent.runId, apiOrigin: parent.apiOrigin }), /IDENTITY_MISMATCH/);
  assert.throws(() => executionConfig({ ...c, expiresAt: '' }), /FIXED_EXPIRY_REQUIRED/);
  assert.throws(() => executionConfig({ ...c, resourceConfirmed: false }), /OWNER_READINESS_REQUIRED/);
  assert.throws(() => executionConfig({ ...c, remainingServiceHours: 0 }), /QUOTA_HEADROOM_REQUIRED/);
  assert.throws(() => executionConfig({ ...c, controlKey: c.clientKey }), /INDEPENDENT_KEYS_REQUIRED/);
});

test('identity-only fingerprints bind the fresh package and preserve accepted mechanics', () => {
  const source = verify();
  assert.equal(source.preparationOnly, false); assert.equal(source.runId, profile.runId);
  assert.equal(profile.apiOrigin, 'https://phdq-f6-direct-api-d4df6c21.onrender.com');
  assert.notEqual(profile.runId, parent.runId); assert.notEqual(profile.apiOrigin, parent.apiOrigin);
  assert.notEqual(source.bundleSha256, '6d5d876bc9d053288f2aea5a0bb26510f8708b30e7e34a2a1da4b9e914bd1d00');
  for (const file of ['readiness.cjs', 'runner.cjs', 'server.cjs', 'timing.cjs', 'fixture.cjs', 'client.js', 'index.html'])
    assert.deepEqual(fs.readFileSync(path.join(__dirname, file)), fs.readFileSync(path.join(__dirname, '../direct-cancellation-successor', file)));
  assert.deepEqual(LIMITS, require('../direct-cancellation-successor/settings.cjs').LIMITS);
});

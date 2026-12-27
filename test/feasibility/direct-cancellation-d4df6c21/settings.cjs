const { createHash, timingSafeEqual } = require('node:crypto');
const profile = require('./run.public.json');
const LIMITS = Object.freeze({ requests: 60, streams: 6, requestBytes: 16384,
  bytes: 1048576, frameBytes: 1024, writerBytes: 16384, quietMs: 15000,
  heartbeatMs: 35000, cadenceMs: 15000, cleanupMs: 5000, measurementMs: 600000,
  evidenceBytes: 1048576, controlMs: 8000 });
function check(value, code) { if (!value) throw Error(code); }
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const validKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function same(a, b) {
  return validKey(a) && validKey(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
function exactExpiry(value, now) {
  const at = Date.parse(value);
  check(Number.isFinite(at) && new Date(at).toISOString() === value && at > now && at <= now + 3600000, 'FIXED_EXPIRY_REQUIRED');
  return at;
}
function configuration(env = process.env, now = Date.now()) {
  check(!Object.keys(env).some(k => /^(AUTH_|PHDQ_|MONGO|DATABASE_|F6_(?!DIRECT_))/.test(k)), 'APPLICATION_CONFIGURATION_FORBIDDEN');
  check([undefined, 'false', 'true'].includes(env.F6_DIRECT_ENABLED), 'INVALID_ENABLE_FLAG');
  const base = { enabled: env.F6_DIRECT_ENABLED === 'true', profile,
    apiOrigin: profile.apiOrigin, fixtureOrigin: profile.fixtureOrigin, limits: LIMITS };
  // A supplied disabled export must belong to this fresh package too.
  for (const [name, expected] of Object.entries({ F6_DIRECT_RUN_ID: profile.runId,
    F6_DIRECT_API_ORIGIN: profile.apiOrigin, F6_DIRECT_FIXTURE_ORIGIN: profile.fixtureOrigin }))
    check(env[name] === undefined || env[name] === expected, 'IDENTITY_MISMATCH');
  if (!base.enabled) return base;
  check(env.F6_DIRECT_RUN_ID === profile.runId && env.F6_DIRECT_API_ORIGIN === profile.apiOrigin &&
    env.F6_DIRECT_FIXTURE_ORIGIN === profile.fixtureOrigin, 'IDENTITY_MISMATCH');
  check(validKey(env.F6_DIRECT_CLIENT_KEY) && validKey(env.F6_DIRECT_CONTROL_KEY) &&
    env.F6_DIRECT_CLIENT_KEY !== env.F6_DIRECT_CONTROL_KEY, 'INDEPENDENT_KEYS_REQUIRED');
  return { ...base, expiresAt: exactExpiry(env.F6_DIRECT_EXPIRES_AT, now),
    clientKey: env.F6_DIRECT_CLIENT_KEY, controlKey: env.F6_DIRECT_CONTROL_KEY };
}
function executionConfig(value, now = Date.now()) {
  check(value.HOSTED_EXECUTION_APPROVED === true, 'EXECUTION_NOT_APPROVED');
  check(value.runId === profile.runId && value.apiOrigin === profile.apiOrigin &&
    value.fixtureOrigin === profile.fixtureOrigin, 'IDENTITY_MISMATCH');
  check(value.resourceConfirmed === true && value.quotasConfirmed === true &&
    value.logsCollecting === true && value.noAutomaticCharges === true, 'OWNER_READINESS_REQUIRED');
  check(/^srv-[a-z0-9]+$/.test(value.serviceId || '') && typeof value.workspaceId === 'string' &&
    value.workspaceId.length > 4 && /^[a-f0-9]{40}$/.test(value.backendCommit || '') &&
    typeof value.deploymentId === 'string' && value.deploymentId.length > 5, 'PUBLICATION_IDENTITY_REQUIRED');
  check(Number.isFinite(value.remainingServiceHours) && value.remainingServiceHours >= 1 &&
    Number.isFinite(value.remainingTransferMiB) && value.remainingTransferMiB >= 10 &&
    Number.isFinite(value.remainingPipelineMinutes) && value.remainingPipelineMinutes >= 1, 'QUOTA_HEADROOM_REQUIRED');
  check(validKey(value.clientKey) && validKey(value.controlKey) && value.clientKey !== value.controlKey, 'INDEPENDENT_KEYS_REQUIRED');
  const expiry = exactExpiry(value.expiresAt, now);
  check(expiry - now >= 600000, 'TEN_MINUTES_REQUIRED');
  return { ...value, expiry };
}
const hash = b => createHash('sha256').update(b).digest('hex');
module.exports = { profile, LIMITS, check, uuid, same, hash, configuration, executionConfig };

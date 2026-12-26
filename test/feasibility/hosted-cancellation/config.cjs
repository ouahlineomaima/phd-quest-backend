const { timingSafeEqual } = require('node:crypto');
const profile = require('./run.public.json');
const LIMITS = Object.freeze({
  requests: 120,
  streams: 14,
  receipts: 20,
  bytes: 2 * 1024 * 1024,
  streamBytes: 16384,
  frameBytes: 1024,
  writerBytes: 16384,
  evidenceBytes: 1024 * 1024,
  quietMs: 15000,
  heartbeatMs: 35000,
  cadenceMs: 15000,
  cleanupMs: 5000,
});
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
function check(value, code) {
  if (!value) throw Error(code);
}
function same(a, b) {
  return (
    /^[a-f0-9]{64}$/.test(a || '') &&
    /^[a-f0-9]{64}$/.test(b || '') &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function origins() {
  return {
    publicOrigin: `https://${profile.pages}.pages.dev`,
    apiOrigin: `https://${profile.render}.onrender.com`,
  };
}
function configuration(env = process.env, now = Date.now()) {
  check(
    !Object.keys(env).some((k) => /^(AUTH_|PHDQ_|F6_MONGODB|MONGO|DATABASE_URL)/.test(k)),
    'APPLICATION_CONFIGURATION_FORBIDDEN',
  );
  check([undefined, 'false', 'true'].includes(env.F6_CANCEL_ENABLED), 'INVALID_ENABLE_FLAG');
  const base = { enabled: env.F6_CANCEL_ENABLED === 'true', profile, ...origins(), limits: LIMITS };
  if (!base.enabled) return base;
  check(
    env.F6_CANCEL_RUN_ID === profile.runId &&
      env.F6_CANCEL_PUBLIC_ORIGIN === base.publicOrigin &&
      env.F6_CANCEL_API_ORIGIN === base.apiOrigin,
    'IDENTITY_MISMATCH',
  );
  const expiresAt = Date.parse(env.F6_CANCEL_EXPIRES_AT);
  check(
    Number.isFinite(expiresAt) &&
      new Date(expiresAt).toISOString() === env.F6_CANCEL_EXPIRES_AT &&
      expiresAt > now &&
      expiresAt <= now + 3600000,
    'EXPIRY_REQUIRED',
  );
  const keys = Object.fromEntries(
    ['EDGE', 'CONTROL'].map((role) => [role, env[`F6_CANCEL_${role}_KEY`]]),
  );
  check(
    Object.values(keys).every((k) => /^[a-f0-9]{64}$/.test(k || '')) &&
      new Set(Object.values(keys)).size === 2,
    'DISTINCT_KEYS_REQUIRED',
  );
  return { ...base, expiresAt, keys };
}
module.exports = { configuration, profile, origins, LIMITS, same, uuid, check };

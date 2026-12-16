const { timingSafeEqual } = require('node:crypto');
const profile = require('./run.public.json');
const LIMITS = Object.freeze({
  requests: 200,
  streams: 2,
  bytes: 32 * 1024 * 1024,
  events: 1000,
  lifetimeMs: 3 * 3600000,
  streamBytes: 64 * 1024,
  slowBytes: 8 * 1024 * 1024,
  writerBytes: 64 * 1024,
  frameBytes: 16 * 1024,
  normalMs: 95000,
  idleMs: 22 * 60000,
  slowMs: 45000,
});
function check(value, code) {
  if (!value) throw Error(code);
}
function equal(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function origin(value, service = false) {
  const url = new URL(value);
  const stem = service ? profile.render : profile.pages;
  check(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash,
    'EXPERIMENT_ORIGIN_INVALID',
  );
  check(
    new RegExp(
      '^' + stem + '(?:-[a-z0-9]+)?\\.' + (service ? 'onrender' : 'pages') + '\\.com$',
    ).test(url.hostname) ||
      (!service && new RegExp('^' + stem + '(?:-[a-z0-9]+)?\\.pages\\.dev$').test(url.hostname)),
    'EXPERIMENT_ORIGIN_MISMATCH',
  );
  if (!service) check(url.hostname.endsWith('.pages.dev'), 'EXPERIMENT_PAGES_REQUIRED');
  return url.origin;
}
function configuration(env = process.env) {
  check(
    !Object.keys(env).some((key) => /^(AUTH_|PHDQ_)/.test(key)),
    'APPLICATION_CONFIG_FORBIDDEN',
  );
  check(['false', 'true', undefined].includes(env.F6_EXPERIMENT_ENABLED), 'ENABLED_FLAG_INVALID');
  const enabled = env.F6_EXPERIMENT_ENABLED === 'true';
  if (!enabled) return { enabled: false, profile, limits: LIMITS };
  check(
    env.F6_RUN_ID === profile.runId && env.F6_DB_NAME === profile.database,
    'EXPERIMENT_IDENTITY_MISMATCH',
  );
  const publicOrigin = origin(env.F6_PUBLIC_ORIGIN);
  check(
    /^f6-experiment\.[a-z0-9]+\.mongodb\.net$/.test(env.F6_ATLAS_HOST ?? ''),
    'ATLAS_EXPERIMENT_HOST_REQUIRED',
  );
  const uri = new URL(env.F6_MONGODB_URI);
  check(
    uri.protocol === 'mongodb+srv:' && uri.hostname === env.F6_ATLAS_HOST && !uri.port && !uri.hash,
    'ATLAS_HOST_MISMATCH',
  );
  check(
    uri.pathname === '/' + profile.database &&
      decodeURIComponent(uri.username) === profile.databaseUser &&
      uri.password,
    'ATLAS_NAMESPACE_MISMATCH',
  );
  check(
    [...uri.searchParams.keys()].every((key) =>
      ['retryWrites', 'w', 'authSource', 'appName'].includes(key),
    ),
    'ATLAS_OPTIONS_FORBIDDEN',
  );
  check(
    uri.searchParams.get('w') === 'majority' && uri.searchParams.get('retryWrites') === 'true',
    'ATLAS_WRITE_CONCERN_REQUIRED',
  );
  check(
    !uri.searchParams.has('authSource') || uri.searchParams.get('authSource') === 'admin',
    'ATLAS_AUTHSOURCE_INVALID',
  );
  const keys = Object.fromEntries(
    ['F6_EDGE_KEY', 'F6_CLIENT_KEY_A', 'F6_CLIENT_KEY_B', 'F6_CONTROL_KEY'].map((key) => {
      check(/^[a-f0-9]{64}$/.test(env[key] ?? ''), key + '_INVALID');
      return [key, env[key]];
    }),
  );
  check(new Set(Object.values(keys)).size === 4, 'EXPERIMENT_KEYS_MUST_DIFFER');
  return {
    enabled,
    profile,
    limits: LIMITS,
    publicOrigin,
    database: profile.database,
    uri: env.F6_MONGODB_URI,
    keys,
  };
}
function authorize(headers, config, control = false) {
  if (!equal(headers['x-f6-edge-key'], config.keys.F6_EDGE_KEY)) return null;
  if (headers.origin && headers.origin !== config.publicOrigin) return null;
  const token = /^Bearer ([a-f0-9]{64})$/.exec(headers.authorization ?? '')?.[1];
  if (control) return equal(token, config.keys.F6_CONTROL_KEY) ? 'control' : null;
  return equal(token, config.keys.F6_CLIENT_KEY_A)
    ? 'a'
    : equal(token, config.keys.F6_CLIENT_KEY_B)
      ? 'b'
      : null;
}
module.exports = { configuration, authorize, origin, equal, check, LIMITS, profile };

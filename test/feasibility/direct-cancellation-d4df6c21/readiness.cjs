const { LIMITS, check, uuid } = require('./settings.cjs');
const COUNTERS = Object.freeze(['requests', 'preflights', 'preflightAllowed', 'originDenied',
  'bearerDenied', 'unexpected', 'streams', 'bodyBytes', 'reservedBytes']);
const PHASES = new Set(['readiness', 'probe-metrics', 'case-metrics', 'stop']);
const DIAGNOSTIC_BYTES = 2048;
const integer = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const PREDICATES = new Set(['stats.object', ...COUNTERS.map(name => name + '.nonnegativeInteger'),
  'halted.boolean', 'enabled.boolean', 'active.nonnegativeInteger', 'ledger.requests.nonnegativeInteger',
  'expectedRequests.nonnegativeInteger', 'requests.withinReservation', 'requests.withinLimit',
  'requests.expected', 'reservedBytes.withinLimit', 'bodyBytes.withinReservation', 'unexpected.zero',
  'halted.allowed', 'probes.originDenied.expected', 'probes.bearerDenied.expected', 'response.httpJson',
  'identity.run', 'identity.boot', 'ready.enabled', 'ready.node', 'ready.expiry', 'ready.commit',
  'ready.bundle', 'ready.activeZero', 'ready.streamsZero', 'ready.firstRequest', 'ready.window']);

function rejectControl(body, ledger, context, failedPredicates, code) {
  // Never spread/stringify the response, error, request, headers, credentials or configuration.
  const stats = object(body?.stats) ? body.stats : {};
  const counters = {}, flags = {}, expected = {
    maxRequests: LIMITS.requests, maxBodyBytes: LIMITS.bytes,
  };
  for (const name of COUNTERS) if (integer(stats[name])) counters[name] = stats[name];
  if (integer(body?.active)) counters.active = body.active;
  if (typeof stats.halted === 'boolean') flags.halted = stats.halted;
  if (typeof body?.enabled === 'boolean') flags.enabled = body.enabled;
  if (integer(ledger.requests)) {
    expected.controllerRequests = ledger.requests;
    if (Number.isSafeInteger(ledger.requests * LIMITS.requestBytes))
      expected.controllerBodyReservation = ledger.requests * LIMITS.requestBytes;
  }
  if (integer(context.expectedRequests)) expected.authoritativeRequests = context.expectedRequests;
  const record = { stage: 'control.rejected', phase: PHASES.has(context.phase) ? context.phase : 'unknown',
    expected, counters, flags, bodyByteSnapshot: 'before-current-response-body', failedPredicates };
  try {
    check(failedPredicates.length > 0 && failedPredicates.every(name => PREDICATES.has(name)), 'DIAGNOSTIC_FORMAT');
    check(Buffer.byteLength(JSON.stringify(record) + '\n') <= DIAGNOSTIC_BYTES, 'DIAGNOSTIC_SIZE');
    ledger.record(record); // Exactly one synchronous persistence attempt before rejection.
  } catch {
    throw Error('DIAGNOSTIC_PERSISTENCE_FAILED'); // No admission, retry or fallback raw logging.
  }
  throw Error(code);
}

function validateCounts(body, ledger, stop = false, context = {}) {
  const failed = [], stats = object(body?.stats) ? body.stats : {};
  const require = (value, name) => { if (!value) failed.push(name); };
  require(object(body?.stats), 'stats.object');
  for (const name of COUNTERS) require(integer(stats[name]), name + '.nonnegativeInteger');
  require(typeof stats.halted === 'boolean', 'halted.boolean');
  require(integer(body?.active), 'active.nonnegativeInteger');
  if (context.phase === 'readiness') require(typeof body?.enabled === 'boolean', 'enabled.boolean');
  require(integer(ledger.requests), 'ledger.requests.nonnegativeInteger');
  if (context.expectedRequests !== undefined) require(integer(context.expectedRequests), 'expectedRequests.nonnegativeInteger');
  if (integer(stats.requests)) {
    if (integer(ledger.requests)) require(stats.requests <= ledger.requests, 'requests.withinReservation');
    require(stats.requests <= LIMITS.requests, 'requests.withinLimit');
    if (integer(context.expectedRequests)) require(stats.requests === context.expectedRequests, 'requests.expected');
  }
  if (integer(stats.reservedBytes)) require(stats.reservedBytes <= LIMITS.bytes, 'reservedBytes.withinLimit');
  if (integer(stats.bodyBytes) && integer(stats.reservedBytes))
    require(stats.bodyBytes <= stats.reservedBytes, 'bodyBytes.withinReservation');
  if (integer(stats.unexpected)) require(stats.unexpected === 0, 'unexpected.zero');
  if (typeof stats.halted === 'boolean') require(stop || !stats.halted, 'halted.allowed');
  if (context.probesComplete) {
    require(stats.originDenied === 1, 'probes.originDenied.expected');
    require(stats.bearerDenied === 1, 'probes.bearerDenied.expected');
  }
  if (failed.length) {
    const code = failed.every(name => name.startsWith('probes.')) ? 'UNEXPECTED_DENIAL_REQUEST' :
      failed.length === 1 && failed[0] === 'requests.expected' ? 'UNEXPECTED_AUTHORITATIVE_REQUEST_COUNT' :
        'AUTHORITATIVE_BUDGET_OR_UNEXPECTED_REQUEST';
    rejectControl(body, ledger, context, failed, code);
  }
}

function validateIdentity(body, ledger, context) {
  const failed = [];
  if (body?.runId !== context.runId) failed.push('identity.run');
  if (!uuid(body?.bootId) || (context.bootId && body.bootId !== context.bootId)) failed.push('identity.boot');
  if (failed.length) rejectControl(body, ledger, context, failed, 'RUN_OR_BOOT_CHANGED');
}

function trustedReady(body, ledger, expected, now = Date.now()) {
  const predicates = {
    'ready.enabled': body.enabled === true,
    'ready.node': body.node === expected.node,
    'ready.expiry': body.expiresAt === expected.expiry,
    'ready.commit': body.commit === expected.commit,
    'ready.bundle': body.bundleSha256 === expected.bundle,
    'ready.activeZero': body.active === 0,
    'ready.streamsZero': body.stats.streams === 0,
    'ready.firstRequest': body.stats.requests === 1,
    'ready.window': expected.expiry - now >= 600000,
  };
  const failed = Object.keys(predicates).filter(name => !predicates[name]);
  if (failed.length) rejectControl(body, ledger,
    { phase: 'readiness', expectedRequests: 1 }, failed,
    failed.length === 1 && failed[0] === 'ready.window' ? 'TEN_MINUTES_REQUIRED_AFTER_READINESS' : 'RUNTIME_IDENTITY_OR_PRIOR_WORK');
  return body.bootId; // Caller may assign a trusted boot only after every readiness check succeeds.
}
module.exports = { COUNTERS, DIAGNOSTIC_BYTES, integer, rejectControl, validateCounts, validateIdentity, trustedReady };

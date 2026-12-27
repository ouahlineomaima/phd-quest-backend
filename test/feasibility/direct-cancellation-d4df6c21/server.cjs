const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { configuration, profile, LIMITS, same, uuid, check } = require('./settings.cjs');
const { fingerprints, verify } = require('./source.cjs');
const BASE = { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer' };
const EXPOSE = 'X-PhDQ-User, X-PhDQ-Session, X-PhDQ-Workspace, Retry-After, X-Request-ID';
function createHarness(config, { audit = row => console.log(JSON.stringify(row)) } = {}) {
  const bootId = randomUUID(), records = new Map(), active = new Map(), preflightCases = new Set();
  const bundle = fingerprints();
  const stats = { requests: 0, preflights: 0, preflightAllowed: 0, originDenied: 0,
    bearerDenied: 0, unexpected: 0, streams: 0, bodyBytes: 0, reservedBytes: 0, halted: false };
  function log(r, stage) { audit({ runId: profile.runId, bootId, caseId: r?.caseId,
    stage, elapsedMs: r ? Math.round(performance.now() - r.started) : 0 }); }
  function force(r, reason) {
    if (!r.open) return;
    r.forced = true; r.reason = reason; log(r, 'forced.' + reason); r.response.destroy();
  }
  function halt(reason) { stats.halted = true; for (const r of active.values()) force(r, reason); }
  const snapshot = r => ({ caseId: r.caseId, bootId, cadence: r.cadence, open: r.open,
    reason: r.reason, forced: r.forced, fault: r.fault, bytes: r.bytes,
    elapsedMs: Math.round(performance.now() - r.started), closedElapsedMs: r.closedElapsedMs ?? null });
  const server = http.createServer({ maxHeaderSize: 8192 }, (req, res) => {
    stats.requests++; // Includes OPTIONS, denials, platform probes and unknown routes.
    res.setHeader('Cache-Control', BASE['Cache-Control']);
    let emitted = 0;
    function output(status, body = null, extra = {}) {
      // Serialized stats include this request's reservation but exclude its response body.
      // Count the body only after serialization; limits and accounting order are unchanged.
      const data = body === null ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
      if (data.length > 4096 || emitted + data.length > LIMITS.requestBytes) {
        halt('body-ceiling'); res.destroy(); return;
      }
      emitted += data.length; stats.bodyBytes += data.length;
      res.writeHead(status, { ...BASE, ...cors, ...(body === null ? {} : { 'Content-Type': 'application/json' }), ...extra });
      res.end(data);
    }
    const origin = req.headers.origin;
    const cors = origin === config.fixtureOrigin ? {
      'Access-Control-Allow-Origin': config.fixtureOrigin,
      'Access-Control-Expose-Headers': EXPOSE,
      Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    } : {};
    const stopRoute = req.method === 'POST' && req.url === '/control/stop';
    if (stats.requests > LIMITS.requests || (stats.requests === LIMITS.requests && !stopRoute)) {
      halt('request-ceiling'); res.writeHead(429, { ...BASE, ...cors }); res.end(); return;
    }
    stats.reservedBytes += LIMITS.requestBytes;
    if (stats.reservedBytes > LIMITS.bytes) { halt('reservation-ceiling'); res.destroy(); return; }
    if (req.headers.host !== new URL(config.apiOrigin).host || req.headers.cookie ||
      req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0 ||
      Object.keys(req.headers).some(k => k.startsWith('x-phdq-')) ||
      req.rawHeaders.filter((_v, index) => index % 2 === 0 && req.rawHeaders[index].toLowerCase() === 'authorization').length > 1) {
      stats.unexpected++; return output(403, { code: 'IDENTITY_OR_BODY_FORBIDDEN' });
    }
    let url;
    try { url = new URL(req.url, config.apiOrigin); } catch { stats.unexpected++; return output(400, { code: 'INVALID_PATH' }); }
    if (url.origin !== config.apiOrigin || /%|\\/.test(req.url)) { stats.unexpected++; return output(400, { code: 'INVALID_PATH' }); }
    const browserRoute = ['/stream', '/probe'].includes(url.pathname);
    if (!browserRoute && !['/ready', '/control/metrics', '/control/stop'].includes(url.pathname)) stats.unexpected++;
    if (req.method === 'OPTIONS') {
      stats.preflights++;
      const names = String(req.headers['access-control-request-headers'] || '').toLowerCase().split(',').map(v => v.trim()).filter(Boolean);
      if (!browserRoute || origin !== config.fixtureOrigin || req.headers['access-control-request-method'] !== 'GET' ||
        !names.every(n => ['authorization', 'last-event-id', 'accept'].includes(n))) {
        if (origin !== config.fixtureOrigin) stats.originDenied++; else stats.unexpected++;
        return output(403, { code: 'PREFLIGHT_DENIED' });
      }
      if (!config.enabled || stats.halted || Date.now() >= config.expiresAt) return output(503, { code: 'WORK_DISABLED' });
      if (url.pathname === '/stream') {
        const caseId = url.searchParams.get('caseId');
        if (!uuid(caseId) || url.searchParams.size !== 2 ||
          !['quiet', 'heartbeat'].includes(url.searchParams.get('cadence')) || preflightCases.size >= LIMITS.streams) {
          stats.unexpected++; return output(400, { code: 'PREFLIGHT_CASE_INVALID' });
        }
        preflightCases.add(caseId);
      } else if (url.search) { stats.unexpected++; return output(400, { code: 'PROBE_QUERY_FORBIDDEN' }); }
      stats.preflightAllowed++;
      return output(204, null, { 'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Last-Event-ID, Accept', 'Access-Control-Max-Age': '0' });
    }
    const bearer = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    const control = same(bearer, config.controlKey), client = same(bearer, config.clientKey);
    if (browserRoute && origin !== config.fixtureOrigin) { stats.originDenied++; return output(403, { code: 'ORIGIN_DENIED' }); }
    if ((browserRoute && !client) || (!browserRoute && !control)) { stats.bearerDenied++; return output(401, { code: 'BEARER_DENIED' }); }
    if (!browserRoute && origin !== undefined) { stats.unexpected++; return output(403, { code: 'CONTROL_ORIGIN_FORBIDDEN' }); }
    if (url.pathname === '/ready' && req.method === 'GET' && !url.search) return output(200, {
      runId: profile.runId, bootId, enabled: config.enabled && !stats.halted && Date.now() < config.expiresAt,
      expiresAt: config.expiresAt || null, bundleSha256: bundle.bundleSha256,
      commit: process.env.RENDER_GIT_COMMIT || null, node: process.versions.node, stats, active: active.size });
    if (!browserRoute && req.headers['x-f6-boot-id'] !== bootId) return output(409, { code: 'BOOT_CHANGED' });
    if (url.pathname === '/control/metrics' && req.method === 'GET' &&
      [...url.searchParams.keys()].every(k => k === 'caseId') && url.searchParams.getAll('caseId').length <= 1) {
      const id = url.searchParams.get('caseId');
      if (id && (!uuid(id) || !records.has(id))) return output(404, { code: 'CASE_NOT_FOUND' });
      return output(200, { runId: profile.runId, bootId, active: active.size, stats,
        record: id ? snapshot(records.get(id)) : null });
    }
    if (stopRoute) { halt('owner-stop'); return output(200, { runId: profile.runId, bootId, halted: true,
      active: active.size, stats, records: [...records.values()].map(snapshot) }); }
    if (!config.enabled || stats.halted || Date.now() >= config.expiresAt) return output(503, { code: 'WORK_DISABLED' });
    const contextHeaders = { 'X-PhDQ-User': 'synthetic-user', 'X-PhDQ-Session': 'synthetic-session',
      'X-PhDQ-Workspace': 'synthetic-workspace', 'X-Request-ID': profile.run8, 'Retry-After': '1' };
    if (url.pathname === '/probe' && req.method === 'GET' && !url.search)
      return output(200, { runId: profile.runId, bootId }, contextHeaders);
    if (url.pathname !== '/stream' || req.method !== 'GET') { stats.unexpected++; return output(404, { code: 'ROUTE_DENIED' }); }
    const caseId = url.searchParams.get('caseId'), cadence = url.searchParams.get('cadence');
    if (!uuid(caseId) || !['quiet', 'heartbeat'].includes(cadence) ||
      url.searchParams.size !== 2 || ![...url.searchParams.keys()].every(k => ['caseId', 'cadence'].includes(k))) {
      stats.unexpected++; return output(400, { code: 'CASE_INVALID' });
    }
    if (records.has(caseId)) return output(409, { code: 'CASE_USED' });
    if (active.size || stats.streams >= LIMITS.streams) return output(429, { code: 'CAPACITY_EXHAUSTED' });
    stats.streams++;
    const r = { caseId, cadence, started: performance.now(), open: true, forced: false,
      fault: false, reason: null, bytes: 0, response: res };
    records.set(caseId, r); active.set(caseId, r);
    const write = text => {
      const data = Buffer.from(text);
      if (data.length > LIMITS.frameBytes || emitted + data.length > LIMITS.requestBytes || res.writableLength > LIMITS.writerBytes) return force(r, 'byte-ceiling');
      emitted += data.length; r.bytes += data.length; stats.bodyBytes += data.length;
      res.write(data);
    };
    const ttl = Math.min(cadence === 'quiet' ? LIMITS.quietMs : LIMITS.heartbeatMs, config.expiresAt - Date.now());
    const expiry = setTimeout(() => force(r, 'safety-expiry'), ttl);
    const heartbeat = cadence === 'heartbeat' ? setInterval(() => write(': heartbeat\n\n'), LIMITS.cadenceMs) : null;
    // Socket signal corroborates Node's hop only; response closure releases the slot.
    req.socket.once('close', () => log(r, 'socket.closed'));
    req.once('aborted', () => log(r, 'request.aborted'));
    res.on('error', err => { if (!['ECONNRESET', 'ERR_STREAM_DESTROYED', 'EPIPE'].includes(err.code)) { r.fault = true; r.reason = 'upstream-fault'; } log(r, 'response.error'); });
    res.once('close', () => { r.open = false; r.closedElapsedMs = Math.round(performance.now() - r.started);
      r.reason ||= 'client-disconnect'; clearTimeout(expiry); clearInterval(heartbeat);
      active.delete(caseId); log(r, 'response.closed'); });
    res.writeHead(200, { ...BASE, ...cors, ...contextHeaders, 'Content-Type': 'text/event-stream; charset=utf-8' });
    res.flushHeaders();
    write('data: ' + JSON.stringify({ runId: profile.runId, bootId, caseId, cadence,
      preflight: preflightCases.has(caseId), ttlMs: ttl }) + '\n\n');
    log(r, 'render.open');
  });
  server.headersTimeout = 5000; server.requestTimeout = 5000;
  server.on('clientError', (_err, socket) => { stats.requests++; stats.unexpected++; halt('protocol-error'); socket.destroy(); });
  const finalExpiry = config.enabled ? setTimeout(() => halt('fixed-expiry'), Math.max(0, config.expiresAt - Date.now())) : null;
  finalExpiry?.unref();
  return { server, stats, records, bootId, bundle,
    async close() { clearTimeout(finalExpiry); halt('fixture-close'); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
if (require.main === module) {
  try {
    check(!profile.preparationOnly, 'SUCCESSOR_PREPARATION_ONLY');
    check(process.versions.node === profile.node, 'NODE_VERSION_MISMATCH'); verify();
    const config = configuration(), harness = createHarness(config), port = Number(process.env.PORT || 10000);
    check(Number.isInteger(port) && port > 0 && port < 65536, 'INVALID_PORT');
    harness.server.listen(port, '0.0.0.0', () => console.log(JSON.stringify({ stage: 'listening', runId: profile.runId,
      bootId: harness.bootId, enabled: config.enabled, bundleSha256: harness.bundle.bundleSha256, node: process.versions.node })));
    process.once('SIGTERM', () => void harness.close().then(() => process.exit(0)));
  } catch (err) { console.error(/^[A-Z_]+$/.test(err.message) ? err.message : 'STARTUP_FAILED'); process.exitCode = 1; }
}
module.exports = { createHarness };

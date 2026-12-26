const http = require('node:http');
const fs = require('node:fs');
const { randomUUID, createHash } = require('node:crypto');
const { configuration, same, uuid, check } = require('./config.cjs');
function createHarness(config, { audit = (row) => console.log(JSON.stringify(row)) } = {}) {
  const bootId = randomUUID(),
    records = new Map(),
    active = new Map();
  const stats = { requests: 0, streams: 0, bytes: 0, halted: false };
  const sourceSha256 = createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');
  const headers = {
    'Cache-Control': 'no-store, private',
    'CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  function log(record, stage) {
    audit({
      runId: config.profile.runId,
      caseId: record?.caseId,
      bootId,
      stage,
      elapsedMs: record ? Math.round(performance.now() - record.started) : 0,
    });
  }
  function reserve(bytes) {
    if (stats.bytes + bytes * 2 > config.limits.bytes) return false;
    stats.bytes += bytes * 2;
    return true;
  }
  function json(res, status, body) {
    const data = Buffer.from(JSON.stringify(body));
    if (data.length > 4096 || !reserve(data.length)) {
      res.writeHead(429, headers);
      res.end();
      return;
    }
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json' });
    res.end(data);
  }
  function snapshot(r) {
    return {
      caseId: r.caseId,
      bootId,
      arm: r.arm,
      cadence: r.cadence,
      open: r.open,
      reason: r.reason,
      forced: r.forced,
      fault: r.fault,
      bytes: r.bytes,
      elapsedMs: Math.round(performance.now() - r.started),
      closedElapsedMs: r.closedElapsedMs ?? null,
    };
  }
  function force(record, reason) {
    if (!record.open) return;
    record.forced = true;
    record.reason = reason;
    log(record, 'forced.' + reason);
    record.response.destroy();
  }
  const server = http.createServer((req, res) => {
    stats.requests++;
    if (stats.requests > config.limits.requests) {
      res.writeHead(429, headers);
      res.end();
      return;
    }
    if (
      req.headers.host !== new URL(config.apiOrigin).host ||
      req.headers.cookie ||
      Number(req.headers['content-length'] || 0) > 0
    )
      return json(res, 403, { code: 'IDENTITY_OR_BODY_FORBIDDEN' });
    const url = new URL(req.url, config.apiOrigin);
    if (req.headers.origin && req.headers.origin !== config.publicOrigin)
      return json(res, 403, { code: 'ORIGIN_FORBIDDEN' });
    if (!config.enabled)
      return json(res, url.pathname === '/ready' && req.method === 'GET' ? 200 : 503, {
        runId: config.profile.runId,
        bootId,
        enabled: false,
      });
    const bearer = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    const control = same(bearer, config.keys.CONTROL),
      edge = same(req.headers['x-phdq-proxy-secret'], config.keys.EDGE);
    if (!control && !edge) return json(res, 403, { code: 'ACCESS_DENIED' });
    if (url.pathname === '/ready' && req.method === 'GET' && !url.search)
      return json(res, 200, {
        runId: config.profile.runId,
        bootId,
        enabled: !stats.halted && Date.now() < config.expiresAt,
        expiresAt: config.expiresAt,
        sourceSha256,
        commit: process.env.RENDER_GIT_COMMIT || null,
      });
    if (
      url.pathname === '/control/metrics' &&
      control &&
      req.method === 'GET' &&
      [...url.searchParams.keys()].every((k) => k === 'caseId')
    ) {
      const id = url.searchParams.get('caseId');
      if (id && (!uuid(id) || !records.has(id))) return json(res, 404, { code: 'CASE_NOT_FOUND' });
      return json(res, 200, {
        runId: config.profile.runId,
        bootId,
        active: active.size,
        stats,
        record: id ? snapshot(records.get(id)) : null,
      });
    }
    if (url.pathname === '/control/stop' && control && req.method === 'POST' && !url.search) {
      if (req.headers['x-f6-boot-id'] !== bootId) return json(res, 409, { code: 'BOOT_CHANGED' });
      stats.halted = true;
      for (const r of active.values()) force(r, 'owner-stop');
      return json(res, 200, { runId: config.profile.runId, bootId, halted: true });
    }
    const direct = url.pathname === '/control/direct-stream' && control;
    if (!(direct || (url.pathname === '/api/events/stream' && edge)) || req.method !== 'GET')
      return json(res, 404, { code: 'ROUTE_FORBIDDEN' });
    if (stats.halted || Date.now() >= config.expiresAt)
      return json(res, 503, { code: 'WORK_STOPPED' });
    const caseId = url.searchParams.get('caseId'),
      cadence = url.searchParams.get('cadence'),
      arm = direct ? 'direct' : url.searchParams.get('arm');
    if (
      [...url.searchParams.keys()].some((k) => !['caseId', 'cadence', 'arm'].includes(k)) ||
      [...url.searchParams.keys()].length !== new Set(url.searchParams.keys()).size ||
      !uuid(caseId) ||
      req.headers['x-request-id'] !== caseId ||
      !['quiet', 'heartbeat'].includes(cadence) ||
      !(direct ? cadence === 'quiet' : ['native', 'relay'].includes(arm))
    )
      return json(res, 400, { code: 'CASE_INVALID' });
    if (records.has(caseId)) return json(res, 409, { code: 'CASE_ALREADY_USED' });
    if (
      active.size ||
      stats.streams >= config.limits.streams ||
      records.size >= config.limits.receipts
    )
      return json(res, 429, { code: 'CAPACITY_EXHAUSTED' });
    stats.streams++;
    const r = {
      caseId,
      cadence,
      arm,
      started: performance.now(),
      open: true,
      reason: null,
      forced: false,
      fault: false,
      bytes: 0,
      response: res,
    };
    records.set(caseId, r);
    active.set(caseId, r);
    const write = (value) => {
      const data = Buffer.from(value);
      if (
        data.length > config.limits.frameBytes ||
        r.bytes + data.length > config.limits.streamBytes ||
        res.writableLength > config.limits.writerBytes ||
        !reserve(data.length)
      ) {
        force(r, 'byte-ceiling');
        return;
      }
      r.bytes += data.length;
      res.write(data);
    };
    const ttl = Math.min(
      cadence === 'quiet' ? config.limits.quietMs : config.limits.heartbeatMs,
      config.expiresAt - Date.now(),
    );
    const expiry = setTimeout(() => force(r, 'safety-expiry'), ttl);
    const heartbeat =
      cadence === 'heartbeat'
        ? setInterval(() => write(': heartbeat\n\n'), config.limits.cadenceMs)
        : null;
    const socketClose = () => log(r, 'socket.closed');
    req.socket.once('close', socketClose);
    req.once('aborted', () => log(r, 'request.aborted'));
    res.on('error', (error) => {
      if (!['ECONNRESET', 'ERR_STREAM_DESTROYED', 'EPIPE'].includes(error.code)) {
        r.fault = true;
        r.reason = 'upstream-fault';
      }
      log(r, 'response.error');
    });
    res.once('close', () => {
      r.open = false;
      r.closedElapsedMs = Math.round(performance.now() - r.started);
      r.reason ||= 'client-disconnect';
      clearTimeout(expiry);
      clearInterval(heartbeat);
      active.delete(caseId);
      req.socket.removeListener('close', socketClose);
      log(r, 'response.closed');
    });
    res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream', 'X-Request-Id': caseId });
    res.flushHeaders();
    write(
      'data: ' +
        JSON.stringify({ runId: config.profile.runId, caseId, bootId, cadence, arm, ttlMs: ttl }) +
        '\n\n',
    );
    log(r, 'render.open');
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  return {
    server,
    stats,
    records,
    bootId,
    sourceSha256,
    async close() {
      stats.halted = true;
      for (const r of active.values()) force(r, 'fixture-close');
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
if (require.main === module) {
  check(process.versions.node === '24.22.3', 'NODE_VERSION_MISMATCH');
  const config = configuration(),
    harness = createHarness(config);
  const port = Number(process.env.PORT || 10000);
  check(Number.isInteger(port) && port > 0 && port <= 65535, 'INVALID_PORT');
  harness.server.listen(port, '0.0.0.0', () =>
    console.log(
      JSON.stringify({
        stage: 'listening',
        runId: config.profile.runId,
        bootId: harness.bootId,
        enabled: config.enabled,
        sourceSha256: harness.sourceSha256,
      }),
    ),
  );
  process.once('SIGTERM', () => {
    void harness.close().then(() => process.exit(0));
  });
}
module.exports = { createHarness };

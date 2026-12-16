/* Standalone synthetic harness. Never imports application startup or real provider configuration. */
const { createServer } = require('node:http');
const { randomUUID } = require('node:crypto');
const { configuration, authorize, profile, LIMITS, check } = require('./config.cjs');
const { Store } = require('./store.cjs');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ROUTES = new Set(['/api/f6/ready', '/api/f6/stream', '/api/f6/metrics', '/api/f6/control']);
async function createHarness(config, store) {
  const bootId = randomUUID(),
    streams = new Set(),
    traces = [];
  const stats = {
    opened: 0,
    closed: 0,
    bytes: 0,
    peakStreams: 0,
    maxWriterBytes: 0,
    postCommitWakeups: 0,
    scenario: null,
  };
  let controlPending = false;
  let polling = false,
    dueRunning = false,
    stopping = false,
    wakeQueued = false,
    workload = null;
  const audit = (row) => {
    const value = { run8: profile.run8, bootId, at: new Date().toISOString(), ...row };
    traces.push(value);
    if (traces.length > 40) traces.shift();
    console.log(JSON.stringify(value));
  };
  function json(res, status, body, extra = {}) {
    if (!res.destroyed) {
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store, private',
        'x-content-type-options': 'nosniff',
        ...extra,
      });
      res.end(JSON.stringify(body));
    }
  }
  function write(entry, value) {
    if (entry.res.destroyed || entry.closed) return false;
    const bytes = Buffer.byteLength(value);
    if (entry.bytes + bytes > entry.maxBytes || entry.res.writableLength > LIMITS.writerBytes) {
      entry.res.destroy();
      return false;
    }
    entry.bytes += bytes;
    stats.bytes += bytes;
    const ok = entry.res.write(value);
    stats.maxWriterBytes = Math.max(stats.maxWriterBytes, entry.res.writableLength);
    if (!ok && !entry.drain) {
      entry.drain = setTimeout(() => entry.res.destroy(), 5000);
      entry.res.once('drain', () => {
        clearTimeout(entry.drain);
        entry.drain = null;
      });
    }
    return ok;
  }
  async function poll() {
    if (!store || !store.available() || polling || !streams.size) return;
    polling = true;
    try {
      for (const audience of new Set(
        [...streams].filter((s) => s.mode !== 'slow').map((s) => s.audience),
      )) {
        const clients = [...streams].filter((s) => s.audience === audience && s.mode !== 'slow');
        if (!clients.length) continue;
        const rows = await store.readEvents(audience, Math.min(...clients.map((s) => s.cursor)));
        for (const event of rows)
          for (const client of clients)
            if (event.seq > client.cursor && !client.res.destroyed) {
              write(
                client,
                `id: ${profile.run8}:${audience}:${event.seq}\nevent: invalidated\ndata: {"sequence":${event.seq}}\n\n`,
              );
              client.cursor = event.seq;
            }
      }
    } catch (error) {
      await store.halt('POLL_FAILED');
      audit({ stage: 'poll', ...store.safeError(error, 'poll') });
      for (const stream of streams) stream.res.destroy();
    } finally {
      polling = false;
    }
  }
  function signal() {
    stats.postCommitWakeups++;
    if (wakeQueued) return;
    wakeQueued = true;
    setImmediate(() => {
      wakeQueued = false;
      void poll();
    });
  }
  store?.bus.on('committed', signal);
  const pollTimer = setInterval(() => {
    void poll();
  }, 2000);
  const dueTimer = setInterval(async () => {
    if (stopping || !store?.available() || dueRunning) return;
    dueRunning = true;
    try {
      await store.due();
    } catch (error) {
      await store.halt('DUE_FAILED');
      audit(store.safeError(error, 'due'));
    } finally {
      dueRunning = false;
    }
  }, 5000);
  async function scenario(name) {
    if (name === 'schedule-idle') return store.schedule();
    if (name === 'cooldown') {
      await store.f6_state.updateOne(
        { _id: 'cooldown:a' },
        { $set: { remaining: 1 } },
        { upsert: true },
      );
      return { retryAfterSeconds: 5 };
    }
    const count = name === 'atlas' ? 161 : 8,
      allocation = await store.reserveEvents(count);
    if (name === 'atlas') {
      try {
        await store.event('a', 'intentional-abort', { abort: true, allocation });
        throw Error('ABORT_DID_NOT_THROW');
      } catch (error) {
        if (error.message !== 'INTENTIONAL_ABORT') throw error;
      }
      check(
        !(await store.f6_events.findOne({ _id: 'intentional-abort' })) &&
          !(await store.f6_entities.findOne({ _id: 'intentional-abort' })),
        'ABORT_LEAK',
      );
    }
    const total = name === 'atlas' ? 160 : 8,
      recipients = Array.from({ length: 24 }, () => new Set());
    let cursor = 0,
      finds = 0;
    for (let i = 0; i < total;) {
      check(store.available() && !stopping, 'WORK_STOPPED');
      const burst = name === 'atlas' && i === 0 ? 4 : 1;
      const began = performance.now();
      await Promise.all(
        Array.from({ length: burst }, (_, offset) =>
          store.event(
            ['a', 'b', 'c', 'd'][(i + offset) % (name === 'atlas' ? 4 : 2)],
            name + '-' + (i + offset),
            { allocation, signal: i % 5 !== 0 },
          ),
        ),
      );
      i += burst;
      if (name === 'atlas' && i % 20 === 0) {
        finds++;
        const rows = await store.readEvents('a', cursor);
        for (const row of rows) {
          cursor = row.seq;
          for (const recipient of recipients) recipient.add(row._id);
        }
      }
      const elapsed = performance.now() - began;
      check(elapsed <= 5000, 'COMMAND_OVERRUN');
      await wait(Math.max(0, burst * 500 - elapsed));
    }
    const validation = [];
    for (const audience of name === 'atlas' ? ['a', 'b', 'c', 'd'] : ['a', 'b']) {
      const rows = await store.f6_events.find({ audience }).sort({ seq: 1 }).limit(1000).toArray();
      check(
        rows.every((row, index) => row.seq === index + 1),
        'NONCONTIGUOUS_EVENTS',
      );
      validation.push({ audience, count: rows.length, contiguous: true });
    }
    return {
      committed: total,
      validation,
      sharedRecipientCount: recipients.length,
      sharedFinds: finds,
      sharedDeliveries: recipients.reduce((sum, recipient) => sum + recipient.size, 0),
      intentionalAbortVerified: name === 'atlas',
    };
  }
  const server = createServer(async (req, res) => {
    res.setTimeout(0);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!ROUTES.has(url.pathname) || /%|\\/.test(req.url))
        return json(res, 404, { code: 'EXPERIMENT_ROUTE_ONLY' });
      if (url.pathname === '/api/f6/ready' && req.method === 'GET' && !url.search)
        return json(res, 200, {
          run8: profile.run8,
          bootId,
          enabled: config.enabled,
          available: Boolean(store?.available()),
          status: 'PROCESS_READY',
        });
      const diagnostic = url.pathname === '/api/f6/metrics' && req.method === 'GET' && !url.search;
      if (!config.enabled || !store || (!diagnostic && (stopping || !store.available())))
        return json(res, 503, { code: 'EXPERIMENT_DISABLED' });
      const control = url.pathname !== '/api/f6/stream',
        audience = authorize(req.headers, config, control);
      if (!audience || (req.method !== 'GET' && req.headers.origin !== config.publicOrigin))
        return json(res, 403, { code: 'EXPERIMENT_ACCESS_DENIED' });
      if (!(await store.admit(diagnostic)))
        return json(res, 429, { code: 'EXPERIMENT_REQUEST_CEILING' }, { 'retry-after': '3600' });
      if (url.pathname === '/api/f6/metrics' && req.method === 'GET' && !url.search)
        return json(res, 200, {
          run8: profile.run8,
          bootId,
          stats,
          traces,
          ...(await store.snapshot()),
        });
      if (url.pathname === '/api/f6/control' && req.method === 'POST' && !url.search) {
        if (req.headers['content-type'] !== 'application/json')
          return json(res, 415, { code: 'JSON_REQUIRED' });
        let text = '';
        for await (const chunk of req) {
          text += chunk;
          if (Buffer.byteLength(text) > 512) return json(res, 413, { code: 'BODY_TOO_LARGE' });
        }
        let body;
        try {
          body = JSON.parse(text);
        } catch {
          return json(res, 400, { code: 'JSON_INVALID' });
        }
        if (
          !body ||
          Object.keys(body).join() !== 'scenario' ||
          !['events', 'atlas', 'schedule-idle', 'cooldown', 'stop'].includes(body.scenario)
        )
          return json(res, 400, { code: 'NAMED_SCENARIO_REQUIRED' });
        if (body.scenario === 'stop') {
          stopping = true;
          await store.halt('OWNER_STOP');
          for (const stream of streams) stream.res.destroy();
          return json(res, 200, { stopped: true });
        }
        if (workload || controlPending) return json(res, 409, { code: 'SCENARIO_RUNNING' });
        controlPending = true;
        try {
          if (!(await store.beginScenario(body.scenario)))
            return json(res, 409, {
              code: 'SCENARIO_ALREADY_ATTEMPTED',
              instruction: 'Inspect metrics; do not replay an uncertain command.',
            });
          workload = scenario(body.scenario)
            .then((result) => store.finishScenario(body.scenario, result))
            .catch(async (error) => {
              await store.halt('SCENARIO_FAILED');
              try {
                await store.finishScenario(body.scenario, null, error);
              } catch {
                /* Not a command retry. */
              }
              audit(store.safeError(error, 'scenario'));
            })
            .finally(() => {
              workload = null;
            });
          return json(res, 202, { accepted: body.scenario, replay: false });
        } finally {
          controlPending = false;
        }
      }
      if (
        url.pathname !== '/api/f6/stream' ||
        req.method !== 'GET' ||
        [...url.searchParams.keys()].some((key) => key !== 'mode')
      )
        return json(res, 405, { code: 'METHOD_OR_QUERY_FORBIDDEN' });
      const mode = url.searchParams.get('mode') ?? 'normal';
      if (!['normal', 'idle', 'slow'].includes(mode))
        return json(res, 400, { code: 'STREAM_MODE_INVALID' });
      const cursorHeader = req.headers['last-event-id'];
      let cursor = 0;
      if (cursorHeader) {
        const match = new RegExp(
          '^' + profile.run8 + ':' + audience + ':(0|[1-9][0-9]{0,6})$',
        ).exec(cursorHeader);
        if (!match) return json(res, 403, { code: 'CURSOR_AUDIENCE_MISMATCH' });
        cursor = Number(match[1]);
      }
      if (!(await store.validCursor(audience, cursor)))
        return json(res, 409, { code: 'CURSOR_RESET_REQUIRED' });
      const cooldown = await store.f6_state.findOneAndUpdate(
        { _id: 'cooldown:' + audience, remaining: 1 },
        { $set: { remaining: 0 } },
        { returnDocument: 'before' },
      );
      if (cooldown) return json(res, 429, { code: 'SYNTHETIC_COOLDOWN' }, { 'retry-after': '5' });
      const duration =
        mode === 'idle' ? LIMITS.idleMs : mode === 'slow' ? LIMITS.slowMs : LIMITS.normalMs;
      const maxBytes = mode === 'slow' ? LIMITS.slowBytes : LIMITS.streamBytes;
      if (streams.size >= 2)
        return json(res, 429, { code: 'STREAM_SLOTS_FULL' }, { 'retry-after': '5' });
      const slot = await store.reserve(maxBytes, duration);
      if (!slot) return json(res, 429, { code: 'EXPERIMENT_CAPACITY' }, { 'retry-after': '5' });
      if (res.destroyed || req.socket.destroyed) {
        await store.release(slot);
        return;
      }
      const supplied = req.headers['x-request-id'],
        trace =
          typeof supplied === 'string' && /^[a-f0-9-]{36}$/.test(supplied)
            ? supplied
            : randomUUID();
      const entry = {
        res,
        audience,
        mode,
        cursor,
        maxBytes,
        bytes: 0,
        slot,
        startedAt: performance.now(),
        drain: null,
        closed: false,
        slowSent: 0,
      };
      streams.add(entry);
      stats.opened++;
      stats.peakStreams = Math.max(stats.peakStreams, streams.size);
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store, private',
        'x-content-type-options': 'nosniff',
        'x-request-id': trace,
      });
      res.flushHeaders();
      const initialRss = process.memoryUsage().rss;
      const finish = setTimeout(
        () => res.end(),
        Math.min(duration, +store.limits.expiresAt - Date.now()),
      );
      const heartbeat = setInterval(() => {
        if (!store.available()) res.destroy();
        else write(entry, ': heartbeat\n\n');
      }, 15000);
      let slow;
      if (mode === 'slow')
        slow = setInterval(() => {
          if (entry.closed || entry.drain) return;
          const payload = `event: load\ndata: ${'x'.repeat(LIMITS.frameBytes - 21)}\n\n`;
          if (entry.bytes + Buffer.byteLength(payload) > maxBytes) res.end();
          else {
            entry.slowSent++;
            write(entry, payload);
          }
        }, 50);
      res.once('close', () => {
        entry.closed = true;
        clearTimeout(finish);
        clearTimeout(entry.drain);
        clearInterval(heartbeat);
        clearInterval(slow);
        streams.delete(entry);
        stats.closed++;
        audit({
          stage: 'render.close',
          trace,
          mode,
          bytes: entry.bytes,
          durationMs: Math.round(performance.now() - entry.startedAt),
          rssDelta: process.memoryUsage().rss - initialRss,
          remainingSubscribers: streams.size,
        });
        void store.release(slot).catch((error) => audit(store.safeError(error, 'slot-release')));
      });
      audit({ stage: 'render.open', trace, mode });
      write(
        entry,
        `event: ready\ndata: ${JSON.stringify({ bootId, mode, run8: profile.run8 })}\n\n`,
      );
      void poll();
    } catch (error) {
      audit({
        stage: 'request',
        name: error?.name ?? 'Error',
        code: typeof error?.code === 'number' ? error.code : null,
      });
      if (!res.headersSent) json(res, 503, { code: 'EXPERIMENT_OPERATION_FAILED' });
      else res.destroy();
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 30;
  async function close() {
    stopping = true;
    clearInterval(pollTimer);
    clearInterval(dueTimer);
    store?.bus.off('committed', signal);
    for (const stream of streams) stream.res.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (workload) await workload;
    await store?.close();
  }
  return { server, close, stats, poll };
}
async function main() {
  const config = configuration();
  let store;
  try {
    if (config.enabled) {
      store = new Store(config);
      await store.open();
    }
    const harness = await createHarness(config, store);
    const port = Number(process.env.PORT ?? 10000);
    check(Number.isInteger(port) && port > 0 && port <= 65535, 'PORT_INVALID');
    await new Promise((resolve) => harness.server.listen(port, '0.0.0.0', resolve));
    console.log(
      JSON.stringify({
        stage: 'listening',
        run8: profile.run8,
        enabled: config.enabled,
        databaseConnected: Boolean(store),
      }),
    );
    for (const signal of ['SIGTERM', 'SIGINT'])
      process.once(signal, () => {
        void harness.close().then(() => process.exit(0));
      });
  } catch (error) {
    await store?.close();
    console.error(
      JSON.stringify({
        stage: 'startup',
        code: 'EXPERIMENT_STARTUP_REFUSED',
        name: error?.name ?? 'Error',
        reason: /^[A-Z_]+$/.test(error?.message ?? '') ? error.message : undefined,
        mongoCode: typeof error?.code === 'number' ? error.code : undefined,
      }),
    );
    process.exitCode = 1;
  }
}
module.exports = { createHarness, ROUTES };
if (require.main === module) void main();

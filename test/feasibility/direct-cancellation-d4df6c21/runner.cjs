/* global window, AbortSignal */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { profile, LIMITS, check, executionConfig } = require('./settings.cjs');
const { verify } = require('./source.cjs');
const { classify } = require('./timing.cjs');
const { rejectControl, validateCounts, validateIdentity, trustedReady } = require('./readiness.cjs');
const wait = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
const PRIVATE_ROOT = path.resolve(__dirname, '../../../.artifacts/feature-6-direct', profile.run8);
const MATRIX = ['quiet', 'heartbeat'].flatMap(cadence => ['reader', 'abort', 'tab'].map(mode => ({ cadence, mode })));
const RECEIPT_OFFSETS = Object.freeze([1500, 5100]);
class Ledger {
  constructor(file) { this.file = file; this.requests = 0; this.streams = 0; this.size = 0; this.started = performance.now(); }
  record(row, final = false) {
    const data = JSON.stringify(row) + '\n', cap = LIMITS.evidenceBytes - (final ? 0 : 65536);
    check(this.size + Buffer.byteLength(data) <= cap, 'EVIDENCE_CEILING');
    fs.appendFileSync(this.file, data, { mode: 0o600 }); this.size += Buffer.byteLength(data);
  }
  reserve(requests = 1, stream = false, stop = false) {
    check(stop || performance.now() - this.started < LIMITS.measurementMs, 'MEASUREMENT_DEADLINE');
    check(this.requests + requests <= LIMITS.requests - (stop ? 0 : 1), 'REQUEST_RESERVATION_LIMIT');
    check(this.streams + Number(stream) <= LIMITS.streams, 'STREAM_LIMIT');
    this.requests += requests; this.streams += Number(stream);
    this.record({ stage: 'request.reserved', requests: this.requests, streams: this.streams,
      reservedBytes: this.requests * LIMITS.requestBytes, stop });
  }
}
async function boundedJson(response) {
  check(response.status === 200 && response.headers.get('content-type')?.includes('application/json'), 'CONTROL_RESPONSE_INVALID');
  const reader = response.body.getReader(); let bytes = Buffer.alloc(0);
  try { for (;;) { const part = await reader.read(); if (part.done) break;
    bytes = Buffer.concat([bytes, Buffer.from(part.value)]); check(bytes.length <= 4096, 'CONTROL_BODY_LIMIT'); }
    return JSON.parse(bytes.toString('utf8'));
  } finally { void reader.cancel().catch(() => {}); }
}
async function readControlResponse(response, ledger, context) {
  let body;
  try { body = await boundedJson(response); }
  catch (err) {
    const code = ['CONTROL_RESPONSE_INVALID', 'CONTROL_BODY_LIMIT'].includes(err.message) ? err.message : 'CONTROL_RESPONSE_INVALID';
    rejectControl(null, ledger, context, ['response.httpJson'], code);
  }
  validateIdentity(body, ledger, context);
  validateCounts(body, ledger, context.stop === true, context);
  return body;
}
async function observe({ caseId, a, b, bootId, get, now = () => performance.now(), sleep = wait }) {
  const snapshots = []; let result = 'UNVERIFIED';
  for (const offset of RECEIPT_OFFSETS) {
    await sleep(b + offset - now());
    const sent = now(), body = await get('/control/metrics?caseId=' + caseId), received = now();
    check(body.record?.caseId === caseId, 'RECEIPT_CASE_MISMATCH');
    snapshots.push({ ...body, sent, received });
    result = classify({ a, b, bootId, snapshots });
    if (result !== 'UNVERIFIED' || !body.record.open) break;
  }
  return { result, snapshots };
}
async function run(value, file = path.join(PRIVATE_ROOT, 'config.private.json')) {
  check(!profile.preparationOnly, 'SUCCESSOR_PREPARATION_ONLY');
  // All gates precede network, browser loading, fixture binding or attempt creation.
  check(process.versions.node === profile.node, 'NODE_VERSION_MISMATCH');
  check(path.resolve(file) === path.join(PRIVATE_ROOT, 'config.private.json'), 'PRIVATE_LOCATION_REQUIRED');
  const config = executionConfig(value), bundle = verify();
  check(!fs.existsSync(path.join(PRIVATE_ROOT, 'attempt.json')) && !fs.existsSync(path.join(PRIVATE_ROOT, 'evidence.jsonl')), 'ATTEMPT_ALREADY_USED');
  fs.writeFileSync(path.join(PRIVATE_ROOT, 'attempt.json'), JSON.stringify({ runId: profile.runId,
    startedAt: new Date().toISOString(), serviceId: config.serviceId, deploymentId: config.deploymentId,
    backendCommit: config.backendCommit, bundleSha256: bundle.bundleSha256 }), { flag: 'wx', mode: 0o600 });
  const ledger = new Ledger(path.join(PRIVATE_ROOT, 'evidence.jsonl')), results = [];
  let bootId, fixture, browser, context, stopSent = false, failure = null, activeSafetyDeadline = 0,
    expectedServerRequests = 0, probesComplete = false;
  const deadline = new AbortController();
  const deadlineTimer = setTimeout(() => {
    deadline.abort();
    void context?.close().catch(() => {}); // Interrupt an in-flight browser operation, not just the next loop.
  }, LIMITS.measurementMs);
  async function get(route, stop = false) {
    check(stop || Date.now() < config.expiry, 'FIXED_EXPIRY_REACHED');
    ledger.reserve(1, false, stop);
    expectedServerRequests++;
    const response = await fetch(config.apiOrigin + route, { method: stop ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + config.controlKey, ...(bootId ? { 'x-f6-boot-id': bootId } : {}) },
      cache: 'no-store', redirect: 'error', signal: stop ? AbortSignal.timeout(LIMITS.controlMs) :
        AbortSignal.any([deadline.signal, AbortSignal.timeout(route === '/ready' ? 75000 : LIMITS.controlMs)]) });
    return readControlResponse(response, ledger, {
      phase: route === '/ready' ? 'readiness' : stop ? 'stop' : route.includes('?caseId=') ? 'case-metrics' : 'probe-metrics',
      runId: profile.runId, bootId, expectedRequests: expectedServerRequests, probesComplete, stop,
    });
  }
  try {
    const ready = await get('/ready');
    bootId = trustedReady(ready, ledger, { node: profile.node, expiry: config.expiry,
      commit: config.backendCommit, bundle: bundle.bundleSha256 });
    ledger.record({ stage: 'ready', runId: profile.runId, bootId, bundleSha256: bundle.bundleSha256, node: ready.node });
    deadline.signal.throwIfAborted();
    const { createFixture } = require('./fixture.cjs'); fixture = await createFixture();
    const { launchBrowser } = require('../../safety/browser.cjs'); browser = await launchBrowser();
    context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block' });
    deadline.signal.throwIfAborted();
    async function pageAt(origin) {
      const page = await context.newPage(); await page.goto(origin, { waitUntil: 'load', timeout: 10000 });
      check(new URL(page.url()).origin === origin, 'FIXTURE_ORIGIN_CHANGED');
      await page.evaluate(key => window.directFixture.configure(key), config.clientKey); return page;
    }
    const probePage = await pageAt(fixture.origin);
    ledger.reserve(2); // Browser OPTIONS + GET; actual count verified at the server.
    expectedServerRequests += 2;
    const probe = await probePage.evaluate(() => window.directFixture.probe());
    check(probe.status === 200 && probe.body.runId === profile.runId && probe.body.bootId === bootId &&
      probe.user === 'synthetic-user' && probe.session === 'synthetic-session' &&
      probe.workspace === 'synthetic-workspace' && probe.retryAfter === '1' && probe.requestId === profile.run8, 'BROWSER_CORS_OR_EXPOSED_HEADERS');
    ledger.reserve(2); expectedServerRequests += 2;
    const denied = await probePage.evaluate(() => window.directFixture.probe({ omitBearer: true }));
    check(denied.status === 401, 'MISSING_BEARER_ACCEPTED_OR_CORS_ERROR'); await probePage.close();
    const wrongPage = await pageAt(fixture.wrongOrigin); ledger.reserve(2); expectedServerRequests++;
    const wrong = await wrongPage.evaluate(() => window.directFixture.probe());
    check(wrong.blocked === true, 'WRONG_ORIGIN_ACCEPTED'); await wrongPage.close();
    const baseline = await get('/control/metrics');
    check(baseline.active === 0 && baseline.stats.streams === 0 && baseline.stats.preflightAllowed >= 2 &&
      baseline.stats.originDenied === 1 && baseline.stats.bearerDenied === 1, 'DENIAL_PROBE_COUNTERS');
    ledger.record({ stage: 'cors.probes', stats: baseline.stats, active: baseline.active, result: 'PASS' });
    probesComplete = true;
    for (const { cadence, mode } of MATRIX) {
      check(performance.now() - ledger.started < LIMITS.measurementMs && Date.now() < config.expiry, 'DEADLINE_REACHED');
      const page = await pageAt(fixture.origin), caseId = randomUUID();
      // Do not close/abort the page in a per-case finally before timing is classified.
      ledger.reserve(2, true);
      expectedServerRequests += 2;
      const first = await page.evaluate(args => window.directFixture.open(args), { caseId, cadence });
      const readyAt = performance.now(); activeSafetyDeadline = readyAt + first.ttlMs + 300;
      check(first.runId === profile.runId && first.bootId === bootId && first.caseId === caseId &&
        first.cadence === cadence && first.preflight === true &&
        first.ttlMs >= (cadence === 'quiet' ? 14000 : 34000), 'STREAM_IDENTITY_OR_PREFLIGHT');
      if (cadence === 'heartbeat') await page.waitForFunction(() => window.directFixture.status()?.heartbeats > 0, null, { timeout: 22000 });
      check(activeSafetyDeadline - performance.now() > 8000, 'SAFETY_EXPIRY_TOO_CLOSE');
      const a = performance.now();
      const action = mode === 'tab' ? (await page.close(), { invoked: true, stage: 'tab.closed' }) :
        await page.evaluate(kind => window.directFixture.cancel(kind), mode);
      const b = performance.now(); check(action.invoked, 'ACTION_UNACKNOWLEDGED');
      ledger.record({ stage: 'client.action', caseId, cadence, mode, a, b, action });
      const observation = await observe({ caseId, a, b, bootId, get });
      ledger.record({ stage: 'case.result', caseId, cadence, mode, a, b, ...observation });
      results.push({ caseId, cadence, mode, result: observation.result });
      check(observation.result === 'PASS', 'CANCELLATION_' + observation.result);
      activeSafetyDeadline = 0;
      if (!page.isClosed()) await page.close();
    }
  } catch (err) {
    failure = deadline.signal.aborted ? 'MEASUREMENT_DEADLINE' :
      /^[A-Z_]+$/.test(err.message) ? err.message : 'BOUNDED_EXECUTION_FAILED';
    try { ledger.record({ stage: 'run.stopped', code: failure }); }
    catch { failure = 'DIAGNOSTIC_PERSISTENCE_FAILED'; }
  } finally {
    try {
      // After failed timing only: let the configured safety expiry happen, no third timing receipt.
      if (activeSafetyDeadline) await wait(activeSafetyDeadline - performance.now());
      if (bootId && !stopSent) {
        stopSent = true; const stopped = await get('/control/stop', true);
        check(stopped.halted && stopped.active === 0, 'STOP_UNCONFIRMED');
        ledger.record({ stage: 'stop.confirmed', bootId, active: stopped.active, stats: stopped.stats,
          records: stopped.records });
      }
    } catch (err) { failure ||= /^[A-Z_]+$/.test(err.message) ? err.message : 'STOP_AMBIGUOUS'; }
    finally {
      clearTimeout(deadlineTimer);
      await context?.close().catch(() => {}); await browser?.close().catch(() => {}); await fixture?.close().catch(() => {});
      try { ledger.record({ stage: 'run.results', results,
        notExecuted: MATRIX.slice(results.length), failure, status: !failure && results.length === 6 ? 'PASS' : 'STOPPED',
        ownerAction: 'Suspend only ' + profile.render + ' immediately; preserve evidence; no retry.' }, true); }
      catch { failure = 'DIAGNOSTIC_PERSISTENCE_FAILED'; }
    }
  }
  return { results, failure, ownerAction: 'Suspend ' + profile.render + ' now.' };
}
if (require.main === module) {
  (async () => {
    check(!profile.preparationOnly, 'SUCCESSOR_PREPARATION_ONLY');
    check(process.argv[2] === 'run', 'USE_RUN_COMMAND');
    const file = process.argv[3]; check(file && path.resolve(file) === path.join(PRIVATE_ROOT, 'config.private.json'), 'PRIVATE_LOCATION_REQUIRED');
    const value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const result = await run(value, file);
    console.log(JSON.stringify({ completedCases: result.results.length, failure: result.failure, ownerAction: result.ownerAction }));
    if (result.failure) process.exitCode = 1;
  })().catch(err => { console.error(/^[A-Z_]+$/.test(err.message) ? err.message : 'PREPARATION_OR_EXECUTION_FAILED'); process.exitCode = 1; });
}
module.exports = { Ledger, observe, RECEIPT_OFFSETS, MATRIX, run, boundedJson, validateCounts,
  readControlResponse, trustedReady, PRIVATE_ROOT };

/* global AbortSignal, AbortController, TextDecoder, window */
const fs = require('node:fs'),
  path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { profile, origins, check, LIMITS } = require('./config.cjs');
const { classify } = require('./timing.cjs');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const privateRoot = path.resolve(
  __dirname,
  '../../../.artifacts/feature-6-cancellation',
  profile.run8,
);
function executionConfig(value, now = Date.now()) {
  check(value.HOSTED_EXECUTION_APPROVED === true, 'EXECUTION_NOT_APPROVED');
  check(
    value.runId === profile.runId &&
      value.publicOrigin === origins().publicOrigin &&
      value.apiOrigin === origins().apiOrigin,
    'IDENTITY_MISMATCH',
  );
  check(
    value.resourcesConfirmed === true &&
      value.quotasConfirmed === true &&
      value.logCaptureConfirmed === true,
    'OWNER_READINESS_REQUIRED',
  );
  check(
    value.remainingServiceHours >= 1 &&
      value.remainingTransferMiB >= 10 &&
      value.remainingFunctionRequests >= 1000,
    'QUOTA_HEADROOM_REQUIRED',
  );
  check(
    /^[a-f0-9]{40}$/.test(value.backendCommit || '') &&
      typeof value.pagesDeploymentId === 'string' &&
      value.pagesDeploymentId.length >= 8,
    'PUBLICATION_IDENTITY_REQUIRED',
  );
  check(
    ['clientKey', 'edgeKey', 'controlKey'].every((k) => /^[a-f0-9]{64}$/.test(value[k] || '')) &&
      new Set([value.clientKey, value.edgeKey, value.controlKey]).size === 3,
    'DISTINCT_KEYS_REQUIRED',
  );
  const expiry = Date.parse(value.expiresAt);
  check(expiry > now + 600000 && expiry <= now + 3600000, 'FIXED_EXPIRY_HEADROOM_REQUIRED');
  return { ...value, expiry };
}
class Ledger {
  constructor(file, started = performance.now()) {
    this.file = file;
    this.started = started;
    this.render = 0;
    this.functions = 0;
    this.bytes = 0;
    this.streams = 0;
    this.size = 0;
  }
  record(row) {
    const text = JSON.stringify(row) + '\n';
    check(this.size + Buffer.byteLength(text) <= LIMITS.evidenceBytes - 262144, 'EVIDENCE_CEILING');
    fs.appendFileSync(this.file, text, { mode: 0o600 });
    this.size += Buffer.byteLength(text);
  }
  reserve(kind, stream = false, stop = false) {
    check(performance.now() - this.started <= 45 * 60000 || stop, 'MEASUREMENT_DEADLINE');
    check(this.render + 1 <= (stop ? 120 : 119), 'RENDER_REQUEST_CEILING');
    check(this.functions + (kind === 'pages' ? 1 : 0) <= 60, 'FUNCTION_REQUEST_CEILING');
    check(this.streams + (stream ? 1 : 0) <= 14, 'STREAM_CEILING');
    const bytes = stream ? 32768 : 8192;
    check(this.bytes + bytes <= LIMITS.bytes, 'TRANSFER_CEILING');
    this.render++;
    if (kind === 'pages') this.functions++;
    if (stream) this.streams++;
    this.bytes += bytes;
    this.record({
      stage: 'request.reserved',
      kind,
      stream,
      render: this.render,
      functions: this.functions,
      streams: this.streams,
      reservedBytes: this.bytes,
    });
  }
}
function sanitizeRecord(input) {
  if (
    input?.runId !== profile.runId ||
    !/^(edge\.|render\.|request\.|response\.|socket\.|forced\.)/.test(input.stage || '')
  )
    return null;
  const output = {};
  for (const k of ['runId', 'caseId', 'bootId', 'stage', 'arm', 'cadence', 'elapsedMs', 'at']) {
    const v = input[k];
    if (typeof v === 'number' && Number.isFinite(v)) output[k] = v;
    else if (typeof v === 'string' && v.length <= 100 && /^[a-zA-Z0-9.:-]+$/.test(v)) output[k] = v;
  }
  return output;
}
async function jsonResponse(response) {
  check(
    response.status === 200 && /application\/json/.test(response.headers.get('content-type') || ''),
    'CONTROL_RESPONSE_INVALID',
  );
  const reader = response.body.getReader();
  let data = Buffer.alloc(0);
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      data = Buffer.concat([data, Buffer.from(chunk.value)]);
      check(data.length <= 4096, 'CONTROL_BODY_CEILING');
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return JSON.parse(data.toString('utf8'));
}
async function firstFrame(reader, controller) {
  const timer = setTimeout(() => controller.abort(), 8000);
  let text = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const part = await reader.read();
      check(!part.done, 'DIRECT_READINESS_MISSING');
      text += decoder.decode(part.value, { stream: true });
      check(Buffer.byteLength(text) <= 1024, 'DIRECT_FRAME_CEILING');
      if (text.includes('\n\n')) {
        const line = text.split('\n').find((value) => value.startsWith('data: '));
        check(line, 'DIRECT_READINESS_INVALID');
        return JSON.parse(line.slice(6));
      }
    }
  } finally {
    clearTimeout(timer);
  }
}
function verifyPackage(directory) {
  const frontend = path.resolve(__dirname, '../../../../phd-quest-frontend');
  const root = path.resolve(frontend, '.artifacts/feature-6-cancellation', profile.run8, 'pages');
  check(path.resolve(directory) === root, 'PACKAGE_LOCATION_REQUIRED');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.public.json'), 'utf8'));
  check(manifest.profile.runId === profile.runId, 'PACKAGE_RUN_MISMATCH');
  for (const entry of manifest.files) {
    check(/^[a-zA-Z0-9_.-]+$/.test(entry.name), 'PACKAGE_PATH_INVALID');
    check(hash(path.join(root, entry.name)) === entry.sha256, 'PACKAGE_FILE_CHANGED');
  }
  check(
    hash(path.join(frontend, 'hosting/cloudflare/api-proxy.mjs')) === manifest.proxySha256 &&
      hash(path.join(root, 'api-proxy.mjs')) === manifest.proxySha256,
    'PROXY_SOURCE_CHANGED',
  );
  return manifest;
}
async function execute(config, directory) {
  // All authorization, identity, package and exclusive attempt gates precede network/browser work.
  const c = executionConfig(config),
    manifest = verifyPackage(directory);
  fs.mkdirSync(privateRoot, { recursive: true });
  const attempt = path.join(privateRoot, 'attempt.json');
  fs.writeFileSync(
    attempt,
    JSON.stringify({
      runId: profile.runId,
      startedAt: new Date().toISOString(),
      expiresAt: c.expiresAt,
      backendCommit: c.backendCommit,
      pagesDeploymentId: c.pagesDeploymentId,
    }),
    { flag: 'wx', mode: 0o600 },
  );
  const ledger = new Ledger(path.join(privateRoot, 'evidence.jsonl'));
  const results = [];
  let bootId,
    browser,
    context,
    stopSent = false;
  const admitted = (body) => {
    check(body.runId === profile.runId && body.bootId === bootId, 'RUN_OR_BOOT_CHANGED');
    return body;
  };
  async function get(route, pages = false, stop = false) {
    check(Date.now() < c.expiry || stop, 'EXPERIMENT_EXPIRED');
    ledger.reserve(pages ? 'pages' : 'render', false, stop);
    const response = await fetch((pages ? c.publicOrigin : c.apiOrigin) + route, {
      method: stop ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + (pages ? c.clientKey : c.controlKey),
        ...(stop ? { 'x-f6-boot-id': bootId } : {}),
      },
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(route === '/ready' ? 70000 : 8000),
    });
    if (pages)
      check(
        response.headers.get('x-f6-proxy-sha256') === manifest.proxySha256,
        'DEPLOYED_PROXY_MISMATCH',
      );
    return jsonResponse(response);
  }
  async function observe(caseId, a, b, readyAt, ttlMs) {
    const snapshots = [];
    let latest,
      result = 'UNVERIFIED';
    for (const offset of [1500, 4000, 5100]) {
      await wait(b + offset - performance.now());
      const sent = performance.now();
      const body = admitted(await get('/control/metrics?caseId=' + caseId));
      const received = performance.now();
      check(body.record?.caseId === caseId, 'METRIC_CASE_MISMATCH');
      latest = { ...body, sent, received };
      snapshots.push(latest);
      result = classify({ a, b, bootId, snapshots });
      if (result !== 'UNVERIFIED' || !body.record.open) break;
    }
    ledger.record({ stage: 'case.timing', caseId, a, b, snapshots, result });
    if (latest.active !== 0) {
      await wait(readyAt + ttlMs + 1000 - performance.now());
      latest = admitted(await get('/control/metrics?caseId=' + caseId));
      check(latest.active === 0 && latest.record?.open === false, 'CLEANUP_UNCONFIRMED');
      ledger.record({ stage: 'case.forced-cleanup', caseId, record: latest.record });
    }
    return result;
  }
  try {
    const direct = await get('/ready');
    bootId = direct.bootId;
    check(
      direct.runId === profile.runId &&
        direct.enabled &&
        direct.expiresAt === c.expiry &&
        direct.sourceSha256 === hash(path.join(__dirname, 'server.cjs')) &&
        direct.commit === c.backendCommit,
      'BACKEND_READINESS_MISMATCH',
    );
    const edge = admitted(await get('/ready', true));
    check(edge.enabled && edge.expiresAt === c.expiry, 'PAGES_READINESS_MISMATCH');
    ledger.record({ stage: 'ready', runId: profile.runId, bootId });
    for (const mode of ['reader', 'abort']) {
      const caseId = randomUUID(),
        controller = new AbortController();
      ledger.reserve('render', true);
      const headerTimer = setTimeout(() => controller.abort(), 70000);
      let response;
      try {
        response = await fetch(
          c.apiOrigin +
            '/control/direct-stream?' +
            new URLSearchParams({ caseId, cadence: 'quiet' }),
          {
            headers: { Authorization: 'Bearer ' + c.controlKey, 'x-request-id': caseId },
            redirect: 'manual',
            cache: 'no-store',
            signal: controller.signal,
          },
        );
      } finally {
        clearTimeout(headerTimer);
      }
      check(response.status === 200, 'DIRECT_ADMISSION_FAILED');
      const reader = response.body.getReader();
      const ready = admitted(await firstFrame(reader, controller));
      const readyAt = performance.now();
      check(ready.caseId === caseId && ready.ttlMs >= 10000, 'DIRECT_FRAME_MISMATCH');
      const a = performance.now();
      if (mode === 'reader') void reader.cancel().catch(() => {});
      else controller.abort();
      const b = performance.now();
      const result = await observe(caseId, a, b, readyAt, ready.ttlMs);
      results.push({ caseId, arm: 'direct', mode, result });
      check(result === 'PASS', 'DIRECT_CONTROL_BLOCKS_ATTRIBUTION');
    }
    const { launchBrowser } = require('../../safety/browser.cjs');
    browser = await launchBrowser();
    context = await browser.newContext({ acceptDownloads: false });
    for (const cadence of ['quiet', 'heartbeat'])
      for (const mode of ['reader', 'abort', 'tab'])
        for (const arm of ['native', 'relay']) {
          check(Date.now() < c.expiry, 'EXPERIMENT_EXPIRED');
          const caseId = randomUUID(),
            page = await context.newPage();
          let ready;
          try {
            await page.goto(c.publicOrigin, { waitUntil: 'load', timeout: 15000 });
            check(new URL(page.url()).origin === c.publicOrigin, 'BROWSER_ORIGIN_CHANGED');
            await page.evaluate((key) => window.cancellationFixture.configure(key), c.clientKey);
            ledger.reserve('pages', true);
            ready = admitted(
              await page.evaluate((args) => window.cancellationFixture.open(args), {
                caseId,
                arm,
                cadence,
              }),
            );
            const readyAt = performance.now();
            check(
              ready.caseId === caseId && ready.arm === arm && ready.cadence === cadence,
              'FRAME_IDENTITY_MISMATCH',
            );
            if (cadence === 'heartbeat')
              await page.waitForFunction(
                () => window.cancellationFixture.status()?.heartbeats > 0,
                null,
                { timeout: 22000 },
              );
            check(performance.now() - readyAt + 8000 < ready.ttlMs, 'INSUFFICIENT_EXPIRY_HEADROOM');
            const a = performance.now();
            const invocation =
              mode === 'tab'
                ? (await page.close(), { invoked: true, stage: 'tab.closed' })
                : await page.evaluate((kind) => window.cancellationFixture.cancel(kind), mode);
            const b = performance.now();
            check(invocation.invoked, 'ACTION_NOT_ACKNOWLEDGED');
            ledger.record({ stage: 'client.action', caseId, arm, cadence, mode, a, b, invocation });
            const result = await observe(caseId, a, b, readyAt, ready.ttlMs);
            const client = page.isClosed()
              ? null
              : await page.evaluate(() => window.cancellationFixture.status());
            ledger.record({
              stage: 'case.result',
              caseId,
              arm,
              cadence,
              mode,
              result,
              client,
              perHop: 'REQUIRES_CORRELATED_TAIL_REVIEW',
            });
            results.push({ caseId, arm, cadence, mode, result });
          } finally {
            if (!page.isClosed()) await page.close();
          }
        }
  } finally {
    try {
      if (bootId && !stopSent) {
        stopSent = true;
        const stopped = admitted(await get('/control/stop', false, true));
        check(stopped.halted, 'STOP_UNCONFIRMED');
        ledger.record({ stage: 'stop.confirmed', bootId });
      }
    } finally {
      await context?.close();
      await browser?.close();
      ledger.record({
        stage: 'run.results',
        results,
        ownerAction: 'Suspend exact temporary Render service; do not retry ambiguous stop.',
      });
    }
  }
  return results;
}
function readPrivate(file) {
  const resolved = path.resolve(file);
  check(resolved.startsWith(privateRoot + path.sep), 'PRIVATE_CONFIG_LOCATION_REQUIRED');
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}
async function main() {
  check(process.versions.node === '24.22.3', 'NODE_VERSION_MISMATCH');
  const [command, file, directory] = process.argv.slice(2);
  if (command === 'run') {
    await execute(readPrivate(file), directory);
    console.log(
      'Bounded run ended. Review sanitized evidence and suspend only the temporary service.',
    );
    return;
  }
  if (command === 'sanitize-tail') {
    readPrivate(file);
    fs.mkdirSync(privateRoot, { recursive: true });
    const output = path.join(privateRoot, 'tail.jsonl');
    let pending = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (text) => {
      pending += text;
      if (pending.length > 65536) throw Error('TAIL_INPUT_CEILING');
      for (;;) {
        const end = pending.indexOf('\n');
        if (end < 0) break;
        const line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        let envelope;
        try {
          envelope = JSON.parse(line);
        } catch {
          continue;
        }
        for (const item of [envelope, ...(envelope.logs || []).flatMap((l) => l.message || [])]) {
          let parsed = item;
          if (typeof item === 'string') {
            try {
              parsed = JSON.parse(item);
            } catch {
              continue;
            }
          }
          const safe = sanitizeRecord(parsed);
          if (!safe) continue;
          const encoded = JSON.stringify(safe) + '\n';
          check(
            (fs.existsSync(output) ? fs.statSync(output).size : 0) + Buffer.byteLength(encoded) <=
              131072,
            'TAIL_OUTPUT_CEILING',
          );
          fs.appendFileSync(output, encoded, { mode: 0o600 });
        }
      }
    });
    return;
  }
  throw Error(
    'Use run <private-config> <exact-package-directory> or sanitize-tail <private-config>',
  );
}
module.exports = { executionConfig, Ledger, sanitizeRecord, verifyPackage, execute, firstFrame };
if (require.main === module)
  main().catch((error) => {
    const code = /^[A-Z][A-Z0-9_]{1,80}$/.test(error.message || '')
      ? error.message
      : 'TRANSPORT_OR_CONTROL_FAILURE';
    console.error('HARNESS_STOPPED: ' + code + '; inspect sanitized evidence. Do not retry.');
    process.exitCode = 1;
  });

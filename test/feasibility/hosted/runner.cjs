/* Explicit operator entry point. Never called by startup or tests; no automatic mutation retries. */
const fs = require('node:fs'),
  path = require('node:path'),
  https = require('node:https');
const { profile, origin, check } = require('./config.cjs');
function executionConfig(file, read = (name) => fs.readFileSync(name, 'utf8')) {
  const directory = path.resolve(__dirname, '../../../.artifacts/feature-6-hosted', profile.run8);
  check(
    path.resolve(file) === path.join(directory, 'config.private.json'),
    'PRIVATE_RUN_CONFIG_REQUIRED',
  );
  const config = JSON.parse(read(file));
  check(config.HOSTED_EXECUTION_APPROVED === true, 'HOSTED_EXECUTION_NOT_APPROVED');
  check(config.F6_RUN_ID === profile.runId, 'RUN_MISMATCH');
  origin(config.F6_PUBLIC_ORIGIN);
  return { config, directory };
}
async function run(file, scenario) {
  const { config, directory } = executionConfig(file),
    base = origin(config.F6_PUBLIC_ORIGIN);
  const out = path.join(directory, 'evidence');
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  if (scenario === 'slow') {
    const began = performance.now();
    let bytes = 0,
      firstByteMs = null,
      status,
      bufferedWhilePaused = 0;
    await new Promise((resolve, reject) => {
      const req = https.get(
        base + '/api/f6/stream?mode=slow',
        {
          highWaterMark: 16384,
          headers: {
            Authorization: 'Bearer ' + config.F6_CLIENT_KEY_A,
            Accept: 'text/event-stream',
          },
        },
        (res) => {
          status = res.statusCode;
          res.pause();
          const paused = setTimeout(() => {
            bufferedWhilePaused = res.readableLength;
            res.resume();
          }, 10000);
          const limit = setTimeout(() => req.destroy(), 45000);
          res.on('data', (chunk) => {
            firstByteMs ??= Math.round(performance.now() - began);
            bytes += chunk.length;
            if (bytes > 8 * 1024 * 1024) req.destroy();
          });
          res.on('error', () => {});
          res.on('close', () => {
            clearTimeout(paused);
            clearTimeout(limit);
            resolve();
          });
        },
      );
      req.setTimeout(90000, () => req.destroy(Error('HEADER_TIMEOUT')));
      req.on('error', reject);
    });
    const report = {
      scenario,
      status,
      bytes,
      firstConsumedByteMs: firstByteMs,
      bufferedWhilePaused,
      durationMs: Math.round(performance.now() - began),
      note: 'Correlate with edge/render close traces and RSS/queue metrics; buffering is not certified from this client alone.',
    };
    fs.writeFileSync(path.join(out, 'slow.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    console.log(JSON.stringify(report));
    return;
  }
  check(['ready', 'metrics'].includes(scenario), 'RUNNER_SCENARIO_FORBIDDEN');
  const began = performance.now();
  const response = await fetch(base + '/api/f6/' + scenario, {
    redirect: 'manual',
    headers: scenario === 'metrics' ? { Authorization: 'Bearer ' + config.F6_CONTROL_KEY } : {},
    signal: AbortSignal.timeout(90000),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    result = { code: 'NON_JSON_WAKE_RESPONSE' };
  }
  const report = {
    scenario,
    status: response.status,
    elapsedMs: Math.round(performance.now() - began),
    result,
  };
  const name = scenario + '-' + Date.now() + '.json';
  fs.writeFileSync(path.join(out, name), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(
    JSON.stringify({
      scenario,
      status: response.status,
      elapsedMs: report.elapsedMs,
      evidence: path.join(out, name),
    }),
  );
}
if (require.main === module)
  run(process.argv[2] ?? '', process.argv[3] ?? '').catch(() => {
    console.error('EXPERIMENT_RUNNER_REFUSED_OR_FAILED');
    process.exitCode = 1;
  });
module.exports = { run, executionConfig };

const fs = require('node:fs');
const path = require('node:path');
const { hash, profile, check } = require('./settings.cjs');
const FILES = ['run.public.json', 'settings.cjs', 'source.cjs', 'timing.cjs', 'server.cjs',
  'fixture.cjs', 'client.js', 'index.html', 'runner.cjs', 'readiness.cjs', 'readiness.test.cjs', 'identity.test.cjs'];
function fingerprints() {
  const files = FILES.map(name => ({ name, sha256: hash(fs.readFileSync(path.join(__dirname, name))) }));
  return { preparationOnly: profile.preparationOnly, runId: profile.runId, closedParentRunId: profile.closedParentRunId,
    node: profile.node, files, bundleSha256: hash(JSON.stringify(files)) };
}
function verify() {
  const actual = fingerprints();
  const expected = JSON.parse(fs.readFileSync(path.join(__dirname, 'source.public.json'), 'utf8'));
  check(JSON.stringify(actual) === JSON.stringify(expected), 'SOURCE_FINGERPRINT_MISMATCH');
  return actual;
}
module.exports = { fingerprints, verify, FILES };

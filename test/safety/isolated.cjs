// Creates its own API and verifies an empty, explicitly named UUID database before any write.
const assert = require('node:assert/strict');
const { legacyHarness } = require('../research-isolation/legacy.cjs');
const mongoose = require('mongoose');
require('reflect-metadata');
const pattern = /^phd_quest_(smoke|stage1|stage2|stage3|stage4)_[a-f0-9]{32}$/;
function target(uri, api) {
  if (api)
    throw new Error(
      'External API_BASE_URL is forbidden: the isolated API must be created by this process.',
    );
  if (!uri)
    throw new Error(
      'Explicit disposable SMOKE_MONGODB_URI and --isolated are required; the running application is never a fallback.',
    );
  const parsed = new URL(uri),
    name = decodeURIComponent(parsed.pathname.slice(1));
  if (
    !['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) ||
    !pattern.test(name) ||
    parsed.searchParams.has('dbName')
  )
    throw new Error(
      'Refusing unverified database: use phd_quest_smoke_<32 hex UUID> (never phd_quest).',
    );
  return name;
}
async function isolated(uri, extra = {}) {
  const name = target(uri);
  // Keep the legacy requested-target nonempty refusal; runtime mutations use the
  // corresponding owned auth-test UUID, subject to both namespace/marker guards.
  const preflight = await mongoose.createConnection(uri).asPromise();
  try {
    assert.equal(
      (await preflight.db.listCollections().toArray()).length,
      0,
      'Requested database must be empty',
    );
  } finally {
    await preflight.close();
  }
  const ownedUri = new URL(uri);
  ownedUri.pathname = '/phd_quest_auth_test_' + name.slice(-32);
  const own = await legacyHarness({ uri: ownedUri.toString() });
  if (extra.APP_TIMEZONE)
    own.app
      .get(require('../../dist-auth/common/application-clock').ApplicationClock)
      .config.set('APP_TIMEZONE', extra.APP_TIMEZONE);
  return own;
}
module.exports = { target, isolated };

const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const privateFiles = require('../research-migration/private-files.cjs');
const root = path.resolve(__dirname, '../..'),
  directory = path.join(root, '.artifacts/social-acceptance'),
  configFile = path.join(directory, 'config.private.ejson');
const DATABASE = 'phd_quest_social_acceptance',
  URI = 'mongodb://127.0.0.1:27017/' + DATABASE + '?replicaSet=rs0&directConnection=true';
const ACCOUNTS = [
  ['alex', 'Alex Morgan'],
  ['sam', 'Sam Chen'],
  ['maya', 'Maya Patel'],
  ['lena', 'Lena Torres'],
  ['noah', 'Noah Bennett'],
  ['rio', 'Rio Kim'],
].map(([alias, name]) => ({ alias, name, email: alias + '@social-acceptance.test' }));
function configuration(create = false) {
  if (!fs.existsSync(configFile)) {
    assert.ok(create, 'Run acceptance seed first.');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    assert.equal(fs.lstatSync(directory).isSymbolicLink(), false);
    if (process.platform === 'win32') {
      const p = directory.replaceAll("'", "''");
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `$g='*'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value+':(OI)(CI)F'; & icacls.exe '${p}' /grant:r $g '*S-1-5-18:(OI)(CI)F' /inheritance:r | Out-Null; if($LASTEXITCODE -ne 0){exit 1}`,
        ],
        { stdio: 'ignore', windowsHide: true },
      );
    }
    privateFiles.write(configFile, {
      version: 1,
      owner: randomUUID(),
      password: 'Local social ' + randomBytes(18).toString('base64url') + '!',
      encryptionKey: randomBytes(32).toString('hex'),
      rateKey: randomBytes(32).toString('hex'),
    });
  }
  const c = privateFiles.read(configFile);
  assert.equal(c.version, 1);
  assert.match(c.owner, /^[a-f0-9-]{36}$/);
  return c;
}
function environment(c) {
  return {
    APP_RUNTIME_MODE: 'auth-dev',
    NODE_ENV: 'development',
    AUTH_SOCIAL_ACCEPTANCE: '1',
    AUTH_PORT: '3000',
    AUTH_MONGODB_URI: URI,
    AUTH_PUBLIC_ORIGIN: 'http://localhost:4200',
    AUTH_ALLOWED_ORIGINS: 'http://localhost:4200',
    AUTH_EMAIL_PROVIDER: 'mailpit',
    AUTH_EMAIL_FROM: 'PhD Quest Acceptance <accounts@social-acceptance.test>',
    AUTH_SMTP_HOST: '127.0.0.1',
    AUTH_SMTP_PORT: '1025',
    AUTH_ENCRYPTION_KEY: c.encryptionKey,
    AUTH_RATE_KEY: c.rateKey,
    AUTH_RATE_SESSION_IP: '1000',
    AUTH_RATE_SESSION_ACCOUNT: '1000',
    AUTH_RATE_REGISTER_IP: '100',
  };
}
async function ownedDatabase(client, c, reserve = false) {
  const db = client.db(DATABASE),
    hello = await db.command({ hello: 1 });
  assert.equal(hello.setName, 'rs0');
  assert.equal(hello.isWritablePrimary, true);
  const entries = await db.listCollections().toArray();
  if (!entries.length && reserve)
    await db.collection('_auth_development').insertOne({
      _id: 'auth-dev',
      application: 'phd-quest-auth',
      version: 1,
      socialAcceptanceOwner: c.owner,
      fixtureVersion: 1,
      seedState: 'reserved',
    });
  const marker = await db.collection('_auth_development').findOne({ _id: 'auth-dev' });
  assert.ok(
    marker &&
      marker.application === 'phd-quest-auth' &&
      marker.version === 1 &&
      marker.socialAcceptanceOwner === c.owner &&
      marker.fixtureVersion === 1,
    'Acceptance ownership proof refused',
  );
  return { db, marker };
}
async function demoFingerprint(client) {
  const {
    CORE_COLLECTIONS,
    ACTIVITY_COLLECTIONS,
  } = require('../../dist-auth/database/research-scope');
  const db = client.db('phd_quest_ux_demo');
  const marker = await db.collection('_auth_development').findOne({
    _id: 'auth-dev',
    application: 'phd-quest-auth',
    uxDemoOwner: { $type: 'string' },
    fixtureVersion: 1,
  });
  assert.ok(marker, 'Existing UX demo boundary required');
  const rows = {};
  for (const name of [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS])
    rows[name] = await db.collection(name).find().sort({ _id: 1 }).toArray();
  const { hash } = require('../research-migration/common.cjs');
  return {
    digest: hash(rows),
    counts: Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length])),
  };
}
const digest = (text) => createHash('sha256').update(text).digest('hex');
module.exports = {
  root,
  directory,
  configFile,
  DATABASE,
  URI,
  ACCOUNTS,
  configuration,
  environment,
  ownedDatabase,
  demoFingerprint,
  digest,
  privateFiles,
};

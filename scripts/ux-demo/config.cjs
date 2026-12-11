const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const privateFiles = require('../research-migration/private-files.cjs');
const root = path.resolve(__dirname, '../..');
const directory = path.join(root, '.artifacts/ux-demo');
const configFile = path.join(directory, 'config.private.ejson');
const URI = 'mongodb://127.0.0.1:27017/phd_quest_ux_demo?replicaSet=rs0&directConnection=true';
const DATABASE = 'phd_quest_ux_demo';

function restrictDirectory() {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(directory).isSymbolicLink()) throw new Error('Demo directory must be local.');
  if (process.platform === 'win32') {
    const escaped = directory.replaceAll("'", "''");
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$ErrorActionPreference='Stop'; $g='*'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value+':(OI)(CI)F'; & icacls.exe '${escaped}' /grant:r $g '*S-1-5-18:(OI)(CI)F' /inheritance:r | Out-Null; if($LASTEXITCODE -ne 0){throw 'Demo ACL configuration failed'}`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
  } else fs.chmodSync(directory, 0o700);
  privateFiles.privateDirectory(directory);
}

function configuration(create = false) {
  if (!fs.existsSync(configFile)) {
    if (!create) throw new Error('Run npm run ux:setup first.');
    restrictDirectory();
    privateFiles.write(configFile, {
      version: 1,
      owner: randomUUID(),
      email: 'researcher@ux-demo.test',
      password: 'Demo research ' + randomBytes(12).toString('base64url') + '!',
      encryptionKey: randomBytes(32).toString('hex'),
      rateKey: randomBytes(32).toString('hex'),
    });
  }
  const config = privateFiles.read(configFile);
  if (
    config.version !== 1 ||
    !/^[a-f0-9-]{36}$/.test(config.owner) ||
    config.email !== 'researcher@ux-demo.test'
  )
    throw new Error('Demo configuration identity mismatch.');
  return config;
}

function environment(config) {
  // Deliberately construct a new environment. Never read .env.auth or provider secrets.
  return {
    APP_RUNTIME_MODE: 'auth-dev',
    NODE_ENV: 'development',
    AUTH_UX_DEMO: '1',
    AUTH_PORT: '3000',
    AUTH_MONGODB_URI: URI,
    AUTH_PUBLIC_ORIGIN: 'http://localhost:4200',
    AUTH_ALLOWED_ORIGINS: 'http://localhost:4200',
    AUTH_EMAIL_PROVIDER: 'memory',
    AUTH_EMAIL_FROM: 'PhD Quest Demo <accounts@ux-demo.test>',
    // Repeated full-page screenshot reviews consume several authenticated reads each.
    AUTH_RATE_SESSION_IP: '1000',
    AUTH_RATE_SESSION_ACCOUNT: '1000',
    AUTH_ENCRYPTION_KEY: config.encryptionKey,
    AUTH_RATE_KEY: config.rateKey,
  };
}

async function ownedDatabase(client, config, reserve = false) {
  const db = client.db(DATABASE);
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  if (!collections.length && reserve) {
    await db.collection('_auth_development').insertOne({
      _id: 'auth-dev',
      application: 'phd-quest-auth',
      version: 1,
      uxDemoOwner: config.owner,
      fixtureVersion: 1,
      seedState: 'reserved',
    });
  }
  const marker = await db.collection('_auth_development').findOne({ _id: 'auth-dev' });
  if (
    !marker ||
    marker.uxDemoOwner !== config.owner ||
    marker.application !== 'phd-quest-auth' ||
    marker.version !== 1 ||
    marker.fixtureVersion !== 1
  )
    throw new Error('Demo ownership proof failed; no database changes allowed.');
  return { db, marker };
}

module.exports = {
  root,
  directory,
  configFile,
  URI,
  DATABASE,
  configuration,
  environment,
  ownedDatabase,
};

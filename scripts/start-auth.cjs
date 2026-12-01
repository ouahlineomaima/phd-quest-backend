const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { assertRuntime } = require('./runtime.cjs');

const LOCAL_AUTH = Object.freeze({
  APP_RUNTIME_MODE: 'auth-dev',
  NODE_ENV: 'development',
  AUTH_PORT: '3000',
  AUTH_MONGODB_URI:
    'mongodb://127.0.0.1:27017/phd_quest_auth_dev?replicaSet=rs0&directConnection=true',
  AUTH_PUBLIC_ORIGIN: 'http://localhost:4200',
  AUTH_ALLOWED_ORIGINS: 'http://localhost:4200',
  AUTH_GOOGLE_REDIRECT_URI: 'http://localhost:4200/api/auth/google/callback',
});
const CONFIG = path.resolve(__dirname, '../infra/.env.auth');

function refused() {
  throw new Error('Local authenticated startup refused. Check the ignored auth configuration.');
}

function localEnvironment(local, inherited = {}) {
  for (const source of [local, inherited]) {
    if (['MONGODB_URI', 'CORS_ORIGINS', 'PORT'].some((key) => source[key])) refused();
    for (const [key, expected] of Object.entries(LOCAL_AUTH))
      if (source[key] !== undefined && source[key] !== expected) refused();
    // Local config is the source of truth for provider/key values. Do not silently
    // replace an existing shell credential, or accept a test-provider override.
    if (source.AUTH_OIDC_TEST_ISSUER || source.AUTH_TEST_OWNER) refused();
  }
  for (const key of Object.keys(local))
    if (key.startsWith('AUTH_') && inherited[key] !== undefined && inherited[key] !== local[key])
      refused();
  return {
    ...inherited,
    ...local,
    ...LOCAL_AUTH,
    AUTH_SMTP_HOST: local.AUTH_SMTP_HOST ?? inherited.AUTH_SMTP_HOST ?? 'localhost',
    AUTH_SMTP_PORT: local.AUTH_SMTP_PORT ?? inherited.AUTH_SMTP_PORT ?? '1025',
  };
}

function loadLocalEnvironment(file = CONFIG, inherited = process.env) {
  if (!fs.existsSync(file) || !fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink())
    refused();
  const env = localEnvironment(parseEnv(fs.readFileSync(file, 'utf8')), inherited);
  // Loading settings performs validation only: no application import, database
  // connection, marker creation, initialization, email or migration.
  require('../dist-auth/auth/auth-settings').validateAuthEnvironment(env);
  return env;
}

function main(args = process.argv.slice(2)) {
  assertRuntime();
  if (args.length && (args.length !== 1 || args[0] !== '--check')) refused();
  const env = loadLocalEnvironment();
  if (args[0] === '--check') {
    process.stdout.write('{"configurationValid":true,"applicationStarted":false}\n');
    return;
  }
  Object.assign(process.env, env);
  require('../dist-auth/auth-main');
}

if (require.main === module) {
  try {
    main();
  } catch {
    process.stderr.write('Authenticated startup refused; check local configuration and build.\n');
    process.exitCode = 1;
  }
}

module.exports = { LOCAL_AUTH, localEnvironment, loadLocalEnvironment, main };

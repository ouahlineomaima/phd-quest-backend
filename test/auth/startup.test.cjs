const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const {
  LOCAL_AUTH,
  localEnvironment,
  loadLocalEnvironment,
} = require('../../scripts/start-auth.cjs');

function settings() {
  return {
    AUTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    AUTH_RATE_KEY: randomBytes(32).toString('hex'),
    AUTH_EMAIL_PROVIDER: 'mailpit',
    AUTH_EMAIL_FROM: 'accounts@phd-quest.test',
  };
}

test('canonical scripts build and start only the authenticated entrypoint', () => {
  const { scripts } = require('../../package.json');
  assert.equal(scripts.build, 'npm run build:auth');
  for (const name of ['start', 'start:dev', 'start:auth'])
    assert.equal(scripts[name], 'node scripts/start-auth.cjs');
  assert.equal(scripts['start:prod'], 'node scripts/start-production.cjs');
  assert.equal(scripts['build:auth'], 'tsc -p tsconfig.auth.json');
});

test('host defaults bind only the existing authenticated database and ports', () => {
  const input = settings(),
    env = localEnvironment(input);
  for (const [key, value] of Object.entries(LOCAL_AUTH)) assert.equal(env[key], value);
  assert.equal(env.AUTH_PORT, '3000');
  assert.equal(env.AUTH_PUBLIC_ORIGIN, 'http://localhost:4200');
  assert.equal(env.AUTH_ENCRYPTION_KEY, input.AUTH_ENCRYPTION_KEY);
  assert.equal(env.AUTH_RATE_KEY, input.AUTH_RATE_KEY);
  assert.equal(env.AUTH_SMTP_HOST, 'localhost');
});

test('canonical port is auth-dev only and email actions use the 4200 origin', () => {
  const { validateAuthEnvironment } = require('../../dist-auth/auth/auth-settings');
  const { authEmail } = require('../../dist-auth/modules/email/business/services/auth-email');
  const env = localEnvironment(settings());
  assert.equal(validateAuthEnvironment(env).port, 3000);
  assert.throws(() =>
    validateAuthEnvironment({
      ...env,
      APP_RUNTIME_MODE: 'auth-test',
      NODE_ENV: 'test',
      AUTH_TEST_OWNER: '00000000-0000-4000-8000-000000000000',
      AUTH_MONGODB_URI: 'mongodb://127.0.0.1:27017/phd_quest_auth_test_' + 'a'.repeat(32),
    }),
  );
  for (const kind of ['verification', 'reset']) {
    const email = authEmail(
      env.AUTH_PUBLIC_ORIGIN,
      'reader@example.test',
      'Researcher',
      'synthetic-token',
      kind,
    );
    assert.ok(email.text.includes('http://localhost:4200/auth/'));
    assert.ok(email.html.includes('http://localhost:4200/auth/'));
    assert.ok(!email.text.includes(':4300'));
  }
});

test('legacy database, origin and port variables refuse instead of falling back', () => {
  for (const key of ['MONGODB_URI', 'CORS_ORIGINS', 'PORT'])
    for (const source of ['local', 'inherited']) {
      const override = { [key]: 'legacy-value' };
      assert.throws(
        () =>
          localEnvironment(
            { ...settings(), ...(source === 'local' ? override : {}) },
            source === 'inherited' ? override : {},
          ),
        /refused/,
      );
    }
});

test('wrong auth database, origin, mode, port and production settings refuse', () => {
  for (const key of Object.keys(LOCAL_AUTH))
    for (const source of ['local', 'inherited']) {
      const override = { [key]: 'incorrect' };
      assert.throws(
        () =>
          localEnvironment(
            { ...settings(), ...(source === 'local' ? override : {}) },
            source === 'inherited' ? override : {},
          ),
        /refused/,
      );
    }
});

test('conflicting provider/key settings and test identity overrides refuse', () => {
  const input = settings();
  assert.throws(() => localEnvironment(input, { AUTH_ENCRYPTION_KEY: 'different' }), /refused/);
  for (const key of ['AUTH_OIDC_TEST_ISSUER', 'AUTH_TEST_OWNER'])
    assert.throws(() => localEnvironment({ ...input, [key]: 'test-only' }), /refused/);
});

test('local file validation preserves contents and rejects missing/invalid secrets without startup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phdq-startup-'));
  const file = path.join(dir, '.env.auth');
  try {
    assert.throws(() => loadLocalEnvironment(file, {}), /refused/);
    fs.writeFileSync(file, 'AUTH_EMAIL_PROVIDER=mailpit\n');
    assert.throws(() => loadLocalEnvironment(file, {}));
    const input = settings(),
      contents = Object.entries(input)
        .map(([k, v]) => k + '=' + v)
        .join('\n');
    fs.writeFileSync(file, contents);
    assert.equal(loadLocalEnvironment(file, {}).AUTH_ENCRYPTION_KEY, input.AUTH_ENCRYPTION_KEY);
    assert.equal(fs.readFileSync(file, 'utf8'), contents);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
});

test('legacy compiled entrypoint refuses before application or database startup', () => {
  const ts = require('typescript');
  const source = fs.readFileSync(path.resolve(__dirname, '../../src/main.ts'), 'utf8');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phdq-legacy-refusal-'));
  const legacy = path.join(dir, 'main.cjs');
  try {
    fs.writeFileSync(
      legacy,
      ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
        .outputText,
    );
    const result = spawnSync(process.execPath, [legacy], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Legacy research startup is disabled/);
  } finally {
    if (fs.existsSync(legacy)) fs.unlinkSync(legacy);
    fs.rmdirSync(dir);
  }
});

test('unknown launcher arguments refuse without exposing environment or starting the app', () => {
  const result = spawnSync(process.execPath, ['scripts/start-auth.cjs', '--legacy'], {
    cwd: path.resolve(__dirname, '../..'),
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, AUTH_ENCRYPTION_KEY: 'sensitive-sentinel' },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Authenticated startup refused/);
  assert.ok(!result.stderr.includes('sensitive-sentinel'));
});

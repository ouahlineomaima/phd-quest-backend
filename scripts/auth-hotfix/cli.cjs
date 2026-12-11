/* Local synthetic acceptance only. Never reads .env.auth or accepts a database override. */
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { MongoClient } = require('mongoose').mongo;
const { assertRuntime } = require('../runtime.cjs');
const files = require('../research-migration/private-files.cjs');
const root = path.resolve(__dirname, '../..'),
  dir = path.join(root, '.artifacts/auth-hotfix'),
  configPath = path.join(dir, 'config.private.ejson'),
  pidPath = path.join(dir, 'backend.private.ejson');
const branch = 'hotfix/4.1-auth-sync',
  origin = 'http://localhost:4301',
  port = 3101;
function branchCheck() {
  assert.equal(
    execFileSync('git', ['branch', '--show-current'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    }).trim(),
    branch,
    'Use only the production-based hotfix branch',
  );
}
function privateDirectory() {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') {
    const escaped = dir.replaceAll("'", "''");
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$g='*'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value+':(OI)(CI)F'; & icacls.exe '${escaped}' /grant:r $g '*S-1-5-18:(OI)(CI)F' /inheritance:r | Out-Null; if($LASTEXITCODE -ne 0){exit 1}`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
  }
  files.privateDirectory(dir);
}
function config() {
  const c = files.read(configPath);
  assert.equal(c.version, 1);
  assert.match(c.database, /^phd_quest_auth_test_[a-f0-9]{32}$/);
  assert.match(c.owner, /^[a-f0-9-]{36}$/);
  return c;
}
const uri = (c) =>
  'mongodb://127.0.0.1:27017/' + c.database + '?replicaSet=rs0&directConnection=true';
const environment = (c) => ({
  APP_RUNTIME_MODE: 'auth-test',
  NODE_ENV: 'test',
  AUTH_PORT: String(port),
  AUTH_PUBLIC_ORIGIN: origin,
  AUTH_MONGODB_URI: uri(c),
  AUTH_TEST_OWNER: c.owner,
  AUTH_ENCRYPTION_KEY: c.encryptionKey,
  AUTH_RATE_KEY: c.rateKey,
});
async function owned(c) {
  const client = await new MongoClient(uri(c)).connect();
  try {
    assert.equal((await client.db().command({ hello: 1 })).setName, 'rs0');
    assert.ok(await client.db().collection('_test_owner').findOne({ _id: c.owner }));
    return client;
  } catch (e) {
    await client.close();
    throw e;
  }
}
async function setup() {
  branchCheck();
  privateDirectory();
  if (fs.existsSync(configPath)) {
    const c = config(),
      client = await owned(c);
    await client.close();
    assert.equal(c.ready, true, 'Incomplete setup retained; inspect before any manual recovery');
    console.log(
      'Existing synthetic fixtures retained. Private guide: ' +
        path.join(dir, 'ACCEPTANCE.private.md'),
    );
    return;
  }
  const c = {
    version: 1,
    database: 'phd_quest_auth_test_' + randomUUID().replaceAll('-', ''),
    owner: randomUUID(),
    encryptionKey: randomBytes(32).toString('hex'),
    rateKey: randomBytes(32).toString('hex'),
    password: 'Synthetic hotfix ' + randomBytes(16).toString('base64url') + '!',
    ready: false,
  };
  const client = await new MongoClient(uri(c)).connect();
  try {
    assert.equal((await client.db().listCollections().toArray()).length, 0);
    await client.db().collection('_test_owner').insertOne({ _id: c.owner });
  } finally {
    await client.close();
  }
  files.write(configPath, c);
  const { createAuthApplication } = require('../../dist-auth/auth/auth-application'),
    { EMAIL_DELIVERY } = require('../../dist-auth/modules/email/business/services/email-delivery'),
    { Client, tokenFrom } = require('../../test/auth/helpers.cjs');
  const app = await createAuthApplication(environment(c), undefined, false);
  await app.listen(0, '127.0.0.1');
  try {
    for (const [index, email] of ['hotfix-a@example.test', 'hotfix-b@example.test'].entries()) {
      const api = new Client(await app.getUrl(), origin);
      await api.flow();
      assert.equal(
        (
          await api.request('/auth/register', {
            email,
            displayName: 'Hotfix ' + (index ? 'Second' : 'Primary'),
            password: c.password,
            passwordConfirmation: c.password,
          })
        ).status,
        202,
      );
      const token = tokenFrom(app.get(EMAIL_DELIVERY).messages.at(-1));
      assert.equal((await api.request('/auth/email/verify', { token })).status, 200);
      assert.equal((await api.request('/auth/login', { email, password: c.password })).status, 200);
      assert.equal((await api.request('/research/initialization', {})).status, 201);
      if (index === 0) {
        const plan = JSON.parse(
          fs.readFileSync(path.join(root, 'docs/contracts/weekly-plan.v1.example.json'), 'utf8'),
        );
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(
          new Date(),
        );
        const sunday = new Date(today + 'T12:00:00Z');
        sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
        plan.weekId = plan.startDate = sunday.toISOString().slice(0, 10);
        sunday.setUTCDate(sunday.getUTCDate() + 6);
        plan.endDate = sunday.toISOString().slice(0, 10);
        plan.title = 'Synthetic hotfix acceptance';
        plan.tasks.forEach((task, i) => {
          task.date = today;
          task.id = 'hotfix-focus-' + i;
          task.title = i ? 'Write synthetic research notes' : 'Read a synthetic research paper';
        });
        assert.equal((await api.request('/weekly-plans/import/preview', plan)).status, 200);
        assert.equal((await api.request('/weekly-plans/import/confirm', plan)).status, 201);
      }
    }
    c.ready = true;
    files.write(configPath, c, { replace: true });
    fs.writeFileSync(
      path.join(dir, 'ACCEPTANCE.private.md'),
      `# Isolated hotfix acceptance\n\nFrontend: ${origin}\nBackend: http://127.0.0.1:${port}\nSynthetic accounts: hotfix-a@example.test and hotfix-b@example.test\nPassword for these fixtures only: ${c.password}\n\nOnly the primary account has the synthetic weekly plan. No personal/provider credentials are loaded.\n\nNode 24, backend directory: node scripts/auth-hotfix/cli.cjs start | stop | status. Existing fixtures are retained.\nFrontend directory: set the child-process PHDQ_AUTH_PROXY_TARGET=http://127.0.0.1:3101, then run ng serve --host localhost --port 4301 --proxy-config proxy.auth.cjs.\n\nUse a separate browser profile. Verify idle/active timers, hide/return, two tabs, second-account isolation, task time review, explicit save and sign-out. Real Google/Resend are intentionally absent.\n`,
      { mode: 0o600 },
    );
    console.log(
      'Two verified synthetic accounts and one weekly plan ready. Private guide: ' +
        path.join(dir, 'ACCEPTANCE.private.md'),
    );
  } finally {
    await app.close();
  }
}
async function serve() {
  branchCheck();
  const c = config(),
    client = await owned(c);
  await client.close();
  assert.equal(c.ready, true);
  const app = await require('../../dist-auth/auth/auth-application').createAuthApplication(
    environment(c),
    undefined,
    false,
  );
  await app.listen(port, '127.0.0.1');
  files.write(pidPath, { pid: process.pid }, { replace: fs.existsSync(pidPath) });
  const stop = async () => {
    await app.close();
    if (fs.existsSync(pidPath) && files.read(pidPath).pid === process.pid) fs.unlinkSync(pidPath);
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
  console.log('Isolated owned hotfix backend ready on3101; production-equivalent limits.');
}
function stop() {
  if (!fs.existsSync(pidPath)) {
    console.log('Managed hotfix backend is stopped.');
    return;
  }
  const p = files.read(pidPath).pid;
  assert.ok(Number.isSafeInteger(p) && p > 1);
  if (process.platform === 'win32') {
    const command = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter 'ProcessId=${p}').CommandLine`,
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    if (!command.trim()) {
      fs.unlinkSync(pidPath);
      return;
    }
    assert.ok(
      command.includes(__filename) && command.includes('serve'),
      'Process identity changed; nothing stopped',
    );
  } else {
    assert.ok(
      fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').includes(__filename),
      'Process identity changed',
    );
  }
  process.kill(p);
  fs.unlinkSync(pidPath);
  console.log('Only the managed hotfix backend stopped; database retained.');
}
async function main() {
  assertRuntime();
  const command = process.argv[2];
  if (command === 'setup') await setup();
  else if (command === 'serve') await serve();
  else if (command === 'start') {
    branchCheck();
    const c = config(),
      client = await owned(c);
    await client.close();
    assert.ok(!fs.existsSync(pidPath), 'Inspect status before starting another process');
    const log = fs.openSync(path.join(dir, 'backend.log'), 'a');
    const child = spawn(process.execPath, [__filename, 'serve'], {
      cwd: root,
      stdio: ['ignore', log, log],
      detached: true,
      windowsHide: true,
    });
    child.unref();
    fs.closeSync(log);
    console.log('Managed hotfix launch requested; use status to verify.');
  } else if (command === 'stop') stop();
  else if (command === 'status') {
    const c = config(),
      client = await owned(c);
    await client.close();
    const r = await fetch('http://127.0.0.1:' + port + '/api/health');
    assert.equal(r.status, 200);
    console.log('PASS: owned isolated database and backend health; port3101, frontend4301.');
  } else throw Error('Choose setup, start, serve, stop or status');
}
main().catch(() => {
  console.error(
    'Isolated hotfix operation refused or failed; inspect local state. No fallback database is used.',
  );
  process.exitCode = 1;
});

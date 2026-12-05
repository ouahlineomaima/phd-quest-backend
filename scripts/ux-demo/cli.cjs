/* global __filename, AbortSignal */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { MongoClient } = require('mongoose').mongo;
const { assertRuntime } = require('../runtime.cjs');
const {
  root,
  directory,
  configFile,
  URI,
  DATABASE,
  configuration,
  environment,
  ownedDatabase,
} = require('./config.cjs');
const { DemoClient } = require('./client.cjs');
const pidFile = path.join(directory, 'backend.pid');

async function connect(config, reserve = false) {
  const client = await new MongoClient(URI, { serverSelectionTimeoutMS: 5000 }).connect();
  try {
    const hello = await client.db(DATABASE).command({ hello: 1 });
    assert.equal(hello.setName, 'rs0', 'Existing local replica set is required');
    assert.equal(hello.isWritablePrimary, true, 'Local primary must be available');
    return { client, ...(await ownedDatabase(client, config, reserve)) };
  } catch (error) {
    await client.close();
    throw error;
  }
}
async function setup() {
  const config = configuration(true),
    { client, db, marker } = await connect(config, true);
  try {
    if (marker.seedState === 'complete') {
      console.log('Existing demo retained; no data reseeded.');
      return;
    }
    assert.equal(
      marker.seedState,
      'reserved',
      'Incomplete seed: inspect the dedicated demo before recovery.',
    );
    assert.equal(
      await db.collection('auth_users').countDocuments(),
      0,
      'Never overwrite demo activity.',
    );
    await db
      .collection('_auth_development')
      .updateOne(
        { _id: 'auth-dev', uxDemoOwner: config.owner },
        { $set: { seedState: 'seeding' } },
      );
    await require('./seed.cjs').seed(config, db);
    console.log('Dedicated synthetic workspace initialized. Credentials: ' + configFile);
  } finally {
    await client.close();
  }
}
function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === 'ESRCH') return false;
    throw e;
  }
}
function managedPid() {
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1, 'Invalid managed process ID');
  return pid;
}
async function portFree() {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () =>
      reject(new Error('Port 3000 is occupied; no existing process was stopped.')),
    );
    server.listen(3000, '127.0.0.1', () => server.close(resolve));
  });
}
async function serve() {
  const config = configuration(),
    { client, marker } = await connect(config);
  await client.close();
  assert.equal(marker.seedState, 'complete', 'Finish demo setup before startup');
  await portFree();
  if (fs.existsSync(pidFile)) {
    assert.equal(processAlive(managedPid()), false, 'Demo backend is already running');
    fs.unlinkSync(pidFile);
  }
  fs.writeFileSync(pidFile, String(process.pid), { flag: 'wx', mode: 0o600 });
  const env = environment(config);
  for (const key of Object.keys(process.env))
    if (/^(AUTH_|APP_RUNTIME_MODE$|NODE_ENV$|MONGODB_URI$|CORS_ORIGINS$|PORT$)/.test(key))
      delete process.env[key];
  Object.assign(process.env, env);
  const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
  let app;
  const cleanup = async () => {
    if (app) await app.close();
    if (fs.existsSync(pidFile) && Number(fs.readFileSync(pidFile, 'utf8')) === process.pid)
      fs.unlinkSync(pidFile);
  };
  try {
    app = await createAuthApplication(env, undefined, false);
    await app.listen(3000, '127.0.0.1');
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => void cleanup().then(() => process.exit(0)));
    console.log('UX demo backend ready at http://127.0.0.1:3000; database=' + DATABASE);
  } catch (error) {
    await cleanup();
    throw error;
  }
}
async function start() {
  configuration();
  await portFree();
  const log = fs.openSync(path.join(directory, 'backend.log'), 'a', 0o600);
  const child = spawn(process.execPath, [__filename, 'serve'], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  fs.closeSync(log);
  for (let i = 0; i < 30; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const response = await fetch('http://127.0.0.1:3000/api/health', {
        signal: AbortSignal.timeout(1000),
      });
      if (
        response.ok &&
        fs.existsSync(pidFile) &&
        Number(fs.readFileSync(pidFile, 'utf8')) === child.pid
      ) {
        console.log('UX demo backend running on port 3000 (PID ' + child.pid + ').');
        return;
      }
    } catch {
      /* bounded startup polling, no mutation retries */
    }
    if (!processAlive(child.pid)) break;
  }
  throw new Error('Demo startup did not complete. Inspect .artifacts/ux-demo/backend.log.');
}
function stop() {
  configuration();
  if (!fs.existsSync(pidFile)) {
    console.log('No managed demo backend.');
    return;
  }
  const pid = managedPid();
  if (processAlive(pid)) {
    const command =
      process.platform === 'win32'
        ? execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}').CommandLine`,
            ],
            { encoding: 'utf8', windowsHide: true },
          )
        : fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    assert.ok(
      command.includes(__filename) && /\bserve\b/.test(command),
      'PID belongs to another process; refusing to stop it',
    );
    process.kill(pid, 'SIGTERM');
  }
  console.log('Only the managed demo backend was stopped; database retained.');
}
async function verify() {
  const config = configuration(),
    { client, db, marker } = await connect(config);
  const api = new DemoClient();
  try {
    assert.equal(marker.seedState, 'complete');
    await api.login(config);
    const summary = await api.request('/gamification/summary');
    const backup = await api.request('/backup/export');
    const preview = await api.request('/backup/preview', { backup });
    assert.ok(preview, 'Existing backup validator accepts complete synthetic history');
    const xp = await db.collection('xp_transactions').find().toArray();
    assert.equal(
      summary.totalXp,
      xp.reduce((n, row) => n + row.amount, 0),
    );
    const goals = await api.request('/goals');
    await api.request('/weekly-plans');
    const roadmap = await api.request('/roadmap');
    await api.request('/dashboard');
    await api.request('/research-skills');
    await api.request('/supervisor-meetings');
    assert.ok(await db.collection('auth_users').findOne({ emailNormalized: config.email }));
    assert.equal(roadmap.length, backup.counts.roadmapLevels);
    // Check current persisted states, not fixed percentages that legitimate demo edits can change.
    const taskStates = new Map(
      backup.data.weeklyPlans.flatMap((plan) =>
        plan.tasks.map((task) => [`${plan.weekId}:${task.id}`, task.status]),
      ),
    );
    for (const goal of goals) {
      const links = goal.linkedTaskIds || [];
      if (!links.length) continue;
      assert.equal(new Set(links).size, links.length);
      assert.ok(links.every((link) => taskStates.has(link)));
      const completed = links.filter((link) => taskStates.get(link) === 'completed').length;
      assert.equal(goal.progress.completed, completed);
      assert.equal(goal.progress.total, links.length);
      assert.equal(goal.progress.percentage, Math.round((completed / links.length) * 100));
    }
    assert.equal(
      await db
        .collection('focus_sessions')
        .countDocuments({ state: { $in: ['running', 'paused'] } }),
      0,
    );
    const counts = {};
    for (const name of [
      'auth_users',
      'workspaces',
      'weekly_plans',
      'goals',
      'roadmap_levels',
      'roadmap_state',
      'research_skills',
      'skill_categories',
      'supervisors',
      'supervisor_meetings',
      'focus_sessions',
      'xp_transactions',
      'daily_activity',
      'achievements',
    ])
      counts[name] = await db.collection(name).countDocuments();
    console.log(
      JSON.stringify(
        {
          database: DATABASE,
          authentication: 'PASS',
          backupIntegrity: 'PASS',
          totalXp: summary.totalXp,
          currentStreak: summary.currentStreak,
          longestStreak: summary.longestStreak,
          counts,
        },
        null,
        2,
      ),
    );
  } finally {
    if (api.jar.size) await api.request('/auth/logout', {}).catch(() => {});
    await client.close();
  }
}
async function main() {
  assertRuntime();
  const command = process.argv[2];
  if (process.argv.length !== 3 || !['setup', 'start', 'serve', 'stop', 'verify'].includes(command))
    throw new Error('Use ux-demo setup|start|serve|stop|verify.');
  await { setup, start, serve, stop, verify }[command]();
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });

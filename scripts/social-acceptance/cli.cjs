/* global __filename, AbortSignal */
const fs = require('node:fs'),
  path = require('node:path'),
  net = require('node:net'),
  assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { MongoClient } = require('mongoose').mongo;
const { assertRuntime } = require('../runtime.cjs');
const {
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
  privateFiles,
} = require('./config.cjs');
const pidFile = path.join(directory, 'backend.pid'),
  manifestFile = path.join(directory, 'manifest.private.ejson'),
  guideFile = path.join(directory, 'ACCEPTANCE.private.md');
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e.code === 'ESRCH') return false;
    throw e;
  }
};
function pid() {
  const value = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(Number.isSafeInteger(value) && value > 1);
  return value;
}
function stopped() {
  assert.ok(
    !fs.existsSync(pidFile) || !alive(pid()),
    'Stop the managed acceptance backend before seed/reset/controlled-clock operations.',
  );
}
async function connect(config, reserve = false) {
  const client = await new MongoClient(URI, { serverSelectionTimeoutMS: 5000 }).connect();
  try {
    return { client, ...(await ownedDatabase(client, config, reserve)) };
  } catch (e) {
    await client.close();
    throw e;
  }
}
async function preserve(config, client) {
  const current = await demoFingerprint(client);
  if (config.uxBaseline)
    assert.equal(
      current.digest,
      config.uxBaseline.digest,
      'UX demo research changed; inspect legitimate activity before replacing the baseline.',
    );
  else {
    config.uxBaseline = current;
    privateFiles.write(configFile, config, { replace: true });
  }
  return current;
}
function guide(config, manifest) {
  const text = `# Feature 4 — private local acceptance\n\nDatabase: ${DATABASE}; frontend http://localhost:4200; backend http://127.0.0.1:3000.\nSeed anchor: ${manifest.anchorDate}. Active fixtures last through anchor +7 days; reseed explicitly when needed.\n\nAll six synthetic accounts use this local-only password:\n\n${config.password}\n\n| Account | Email | Friend code | Scenario |\n| --- | --- | --- | --- |\n${manifest.accounts.map((a, i) => `| ${a.name} | ${a.email} | ${a.friendCode} | ${['Primary acceptance account; Sam and Maya accepted', 'Accepted friend; sends primary a competition invitation', 'Accepted friend; withdrawn from one competition', 'Pending incoming request to primary', 'Pending outgoing request from primary', 'Verified non-friend with zero activity'][i]} |`).join('\n')}\n\n## Commands (backend repository; Node 24)\n\n- node scripts/social-acceptance/cli.cjs seed — idempotent, retains completed fixtures.\n- node scripts/social-acceptance/cli.cjs use — switch the existing local port3000 from managed UX demo to this owned database.\n- node scripts/social-acceptance/cli.cjs stop — stop only this managed backend.\n- node scripts/social-acceptance/cli.cjs normal — stop acceptance and restore the normal managed UX demo. Frontend stays on4200.\n- node scripts/social-acceptance/cli.cjs reset --confirm-owned-fixtures — with acceptance stopped, clears ONLY verified owned acceptance fixtures, retaining indexes, config, keys and the UX demo. Then seed and use again.\n- node scripts/social-acceptance/cli.cjs deadline activeChallenge — with acceptance stopped, settle ONLY this named synthetic scenario at its stored deadline using a local process clock. No OS clock or application rules change. Restart with use; reset/reseed to repeat.\n- node scripts/social-acceptance/cli.cjs verify — read-only database inventory, preservation and Mailpit capture check.\n\n## Ordered manual checklist\n\n1. Sign in as Alex. Friends shows accepted Sam/Maya, incoming Lena, outgoing Noah. Copy code and inspect aggregate drawers; no private task/goal text or email is shared.\n2. Use separate browser profiles for other accounts. Discover Rio by exact email/code; send/cancel. Accept/decline requests from the appropriate account; decline gives a seven-day cooldown. Removing a friend revokes profile/leaderboard access without erasing competitions.\n3. Change all five leaderboard metrics and three periods. Historical imported synthetic activity differs by period; equal values share ranks; Rio has initialized zero activity. Pagination defaults to five.\n4. Inspect upcoming race/challenge and all three competition drawer tabs. Edit rules: review renewed acceptance warning; invitees must accept the current version again. Metadata-only edits retain acceptance.\n5. Open Live · One task from victory. Alex is at2/3. In Weekly plan select week ${manifest.victoryTask.weekId}; complete the remaining Write/refine task with id ${manifest.victoryTask.taskId} (task title: Refine a research question). Return to competition; logical completion appears immediately, saved winner materializes on guarded reconciliation or the worker's next tick. Do not complete a different task first if preserving this exact scenario.\n6. Inspect completed race/challenge, shared goal winners, expired race with no winner, cancelled and withdrawn scenarios. Challenge has scores without a fabricated target bar.\n7. Accept/decline primary's pending competition invitation from Sam. Inspect notification bell/history read/unread, mark-all, contextual actions and pagination. Resolved invitations offer no stale action.\n8. For controlled deadline, stop acceptance, run deadline activeChallenge, then use. The same domain settlement service finalizes stored evidence; no fabricated score is inserted. Reset/reseed before another controlled lifecycle run.\n9. Open http://localhost:8025 and search to:alex@social-acceptance.test (or another fixture address). Inspect friend/competition invitation mail. Links require sign-in and never accept invitations. Existing captured emails are never cleared.\n10. Verify light/dark, 1366×650 and390×844, keyboard tabs/menus/drawer close, fixed footers and unsaved drafts. Sign out/in as Rio: no Alex research, no friend profiles, no competition access.\n11. Settings → Backup preview warns that restoration forfeits unfinished competition participation. Do not restore personal backups into these fixtures.\n12. To return to ordinary local review: node scripts/social-acceptance/cli.cjs normal. Existing UX-demo research digest is checked and retained.\n\nFixture research uses normal domain operations with an explicit synthetic seeding clock and represents retained imported history predating these test-account registrations. Runtime uses real time. No reusable credentials belong in Git. No external provider is configured; Mailpit permits only synthetic .test/.invalid addresses.\n`;
  assert.equal(fs.existsSync(guideFile) && fs.lstatSync(guideFile).isSymbolicLink(), false);
  fs.writeFileSync(guideFile, text, { mode: 0o600 });
}
async function seed() {
  const config = configuration(true);
  const { client, db, marker } = await connect(config, true);
  try {
    await preserve(config, client);
    if (marker.seedState === 'complete') {
      assert.ok(fs.existsSync(manifestFile), 'Completed fixture manifest required');
      guide(config, privateFiles.read(manifestFile));
      console.log('Existing owned acceptance fixtures retained; no reseed. Guide: ' + guideFile);
      return;
    }
    stopped();
    assert.equal(marker.seedState, 'reserved', 'Incomplete seed requires explicit owned reset.');
    assert.equal(
      await db.collection('auth_users').countDocuments(),
      0,
      'Never seed over existing accounts',
    );
    const reserved = await db
      .collection('_auth_development')
      .updateOne(
        { _id: 'auth-dev', socialAcceptanceOwner: config.owner, seedState: 'reserved' },
        { $set: { seedState: 'seeding' } },
      );
    assert.equal(reserved.modifiedCount, 1, 'Seed reservation changed; no replay allowed');
    const manifest = await require('./seed.cjs').seed(config, db);
    privateFiles.write(manifestFile, manifest, { replace: fs.existsSync(manifestFile) });
    guide(config, manifest);
    await preserve(config, client);
    console.log('Six synthetic accounts and social scenarios ready. Private guide: ' + guideFile);
  } finally {
    await client.close();
  }
}
async function portFree() {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', () =>
      reject(Error('Port3000 is occupied; no unknown process was stopped.')),
    );
    server.listen(3000, '127.0.0.1', () => server.close(resolve));
  });
}
async function serve() {
  const config = configuration(),
    { client, marker } = await connect(config);
  await client.close();
  assert.equal(marker.seedState, 'complete');
  await portFree();
  if (fs.existsSync(pidFile)) {
    assert.equal(alive(pid()), false);
    fs.unlinkSync(pidFile);
  }
  fs.writeFileSync(pidFile, String(process.pid), { flag: 'wx', mode: 0o600 });
  const env = environment(config);
  for (const key of Object.keys(process.env))
    if (/^(AUTH_|APP_RUNTIME_MODE$|NODE_ENV$|MONGODB_URI$|CORS_ORIGINS$|PORT$)/.test(key))
      delete process.env[key];
  Object.assign(process.env, env);
  const app = await require('../../dist-auth/auth/auth-application').createAuthApplication(
    env,
    undefined,
    false,
  );
  const cleanup = async () => {
    await app.close();
    if (fs.existsSync(pidFile) && Number(fs.readFileSync(pidFile, 'utf8')) === process.pid)
      fs.unlinkSync(pidFile);
  };
  try {
    await app.listen(3000, '127.0.0.1');
    for (const signal of ['SIGTERM', 'SIGINT'])
      process.once(signal, () => void cleanup().then(() => process.exit(0)));
    console.log('Owned social acceptance backend ready on3000.');
  } catch (e) {
    await cleanup();
    throw e;
  }
}
async function start() {
  const config = configuration(),
    { client, marker } = await connect(config);
  try {
    await preserve(config, client);
    assert.equal(marker.seedState, 'complete');
  } finally {
    await client.close();
  }
  if (fs.existsSync(pidFile) && alive(pid())) {
    console.log('Managed acceptance backend already running.');
    return;
  }
  await portFree();
  const log = fs.openSync(path.join(directory, 'backend.log'), 'a', 0o600),
    child = spawn(process.execPath, [__filename, 'serve'], {
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    });
  child.unref();
  fs.closeSync(log);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const r = await fetch('http://127.0.0.1:3000/api/health', {
        signal: AbortSignal.timeout(1000),
      });
      if (r.ok && fs.existsSync(pidFile) && pid() === child.pid) {
        console.log('Social acceptance operational on4200/3000. Guide: ' + guideFile);
        return;
      }
    } catch {
      /* Bounded read-only startup polling. */
    }
    if (!alive(child.pid)) break;
  }
  throw Error('Acceptance startup failed; inspect the ignored local backend.log.');
}
function stop() {
  configuration();
  if (!fs.existsSync(pidFile)) return;
  const target = pid();
  if (alive(target)) {
    const command =
      process.platform === 'win32'
        ? execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              `(Get-CimInstance Win32_Process -Filter 'ProcessId = ${target}').CommandLine`,
            ],
            { encoding: 'utf8', windowsHide: true },
          )
        : fs.readFileSync('/proc/' + target + '/cmdline', 'utf8');
    assert.ok(command.includes(__filename) && /\bserve\b/.test(command), 'PID ownership refused');
    process.kill(target, 'SIGTERM');
  }
  console.log('Only the managed acceptance backend stopped; database retained.');
}
async function use() {
  const config = configuration(),
    { client, marker } = await connect(config);
  try {
    assert.equal(marker.seedState, 'complete');
    await preserve(config, client);
  } finally {
    await client.close();
  }
  execFileSync(process.execPath, [path.join(root, 'scripts/ux-demo/cli.cjs'), 'stop'], {
    stdio: 'inherit',
    windowsHide: true,
  });
  await start();
}
async function normal() {
  stop();
  await new Promise((r) => setTimeout(r, 500));
  execFileSync(process.execPath, [path.join(root, 'scripts/ux-demo/cli.cjs'), 'start'], {
    stdio: 'inherit',
    windowsHide: true,
  });
}
async function reset() {
  assert.equal(
    process.argv[3],
    '--confirm-owned-fixtures',
    'Explicit owned-fixture reset acknowledgement required',
  );
  const config = configuration();
  stopped();
  const { client, db } = await connect(config);
  try {
    await preserve(config, client);
    const {
        SOCIAL_COLLECTIONS,
      } = require('../../dist-auth/modules/social/persistence/models/social.model'),
      {
        CORE_COLLECTIONS,
        ACTIVITY_COLLECTIONS,
      } = require('../../dist-auth/database/research-scope'),
      {
        AUTH_COLLECTIONS,
      } = require('../../dist-auth/modules/auth/persistence/repositories/auth.repository');
    const allowed = [
      ...SOCIAL_COLLECTIONS,
      ...CORE_COLLECTIONS,
      ...ACTIVITY_COLLECTIONS,
      ...AUTH_COLLECTIONS,
      'workspaces',
      'workspace_memberships',
      '_auth_development',
    ];
    const entries = await db.listCollections().toArray();
    assert.ok(
      entries.every((r) => allowed.includes(r.name)),
      'Unexpected collection; reset refused',
    );
    const users = await db
      .collection('auth_users')
      .find({}, { projection: { emailNormalized: 1 } })
      .toArray();
    assert.ok(
      users.length <= 6 && users.every((u) => ACCOUNTS.some((a) => a.email === u.emailNormalized)),
      'Unexpected account; reset refused',
    );
    const workspaces = await db
      .collection('workspaces')
      .find({}, { projection: { createdBy: 1 } })
      .toArray();
    assert.ok(
      workspaces.every((w) => users.some((u) => u._id.equals(w.createdBy))),
      'Unexpected workspace; reset refused',
    );
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        await ownedDatabase(client, config);
        for (const { name } of entries)
          if (name !== '_auth_development') await db.collection(name).deleteMany({}, { session });
        await db
          .collection('_auth_development')
          .updateOne(
            { _id: 'auth-dev', socialAcceptanceOwner: config.owner },
            { $set: { seedState: 'reserved' }, $unset: { anchorDate: '', seededAt: '' } },
            { session },
          );
      });
    } finally {
      await session.endSession();
    }
    await preserve(config, client);
    console.log(
      'Only verified owned social fixtures reset; indexes/configuration/UX demo retained. Run seed then use.',
    );
  } finally {
    await client.close();
  }
}
async function deadline() {
  const config = configuration();
  stopped();
  const manifest = privateFiles.read(manifestFile),
    key = process.argv[3];
  assert.ok(
    ['activeChallenge', 'activeRace', 'upcomingRace', 'upcomingChallenge'].includes(key),
    'Choose an approved named fixture',
  );
  const { client, db } = await connect(config);
  try {
    await preserve(config, client);
    const row = await db.collection('competitions').findOne({ _id: manifest.competitions[key] });
    assert.ok(row && manifest.accounts.some((a) => a.userId === row.creator));
    const otherBefore = JSON.stringify(
      await db
        .collection('competitions')
        .find({ _id: { $ne: row._id } })
        .sort({ _id: 1 })
        .toArray(),
    );
    const { AuthClock } = require('../../dist-auth/auth/auth-settings'),
      clock = new AuthClock();
    clock.now = () => new Date(+row.endsAt + 1);
    const app = await require('../../dist-auth/auth/auth-application').createAuthApplication(
      environment(config),
      clock,
      false,
    );
    try {
      const {
        SocialWorker,
      } = require('../../dist-auth/modules/social/business/services/social-worker');
      app.get(SocialWorker).onApplicationBootstrap = () => {};
      await app.init();
      const {
        CompetitionsService,
      } = require('../../dist-auth/modules/competitions/business/services/competitions.service');
      await app.get(CompetitionsService).process(row._id);
      assert.equal(
        JSON.stringify(
          await db
            .collection('competitions')
            .find({ _id: { $ne: row._id } })
            .sort({ _id: 1 })
            .toArray(),
        ),
        otherBefore,
        'Other competition records must remain unchanged',
      );
      console.log(
        'Named owned fixture settled through the normal domain service. Reset/reseed to repeat.',
      );
    } finally {
      await app.close();
    }
    await preserve(config, client);
  } finally {
    await client.close();
  }
}
async function verify() {
  const config = configuration(),
    { client, db, marker } = await connect(config);
  try {
    await preserve(config, client);
    assert.equal(marker.seedState, 'complete');
    const manifest = privateFiles.read(manifestFile),
      primary = manifest.accounts.find((a) => a.alias === 'alex');
    const race = await db
      .collection('competitions')
      .findOne({ _id: manifest.competitions.activeRace });
    const member = await db
      .collection('competition_members')
      .findOne({ competitionId: race._id, userId: primary.userId });
    const states = await db
      .collection('competitions')
      .aggregate([{ $group: { _id: '$state', count: { $sum: 1 } } }])
      .toArray();
    const users = await db.collection('auth_users').countDocuments();
    assert.equal(users, 6);
    const captured = (await require('./mailpit.cjs').messages()).filter((m) =>
      m.To?.some((t) => t.Address?.endsWith('@social-acceptance.test')),
    );
    console.log(
      JSON.stringify({
        database: DATABASE,
        users,
        workspaces: await db.collection('workspaces').countDocuments(),
        friendships: await db.collection('friendships').countDocuments(),
        competitions: await db.collection('competitions').countDocuments(),
        competitionStates: Object.fromEntries(states.map((row) => [row._id, row.count])),
        manualVictoryScenario: { state: race.state, score: member.score, target: race.target },
        evidence: await db.collection('social_activity_evidence').countDocuments(),
        capturedSyntheticEmails: captured.length,
        uxDemoPreserved: true,
      }),
    );
  } finally {
    await client.close();
  }
}
async function refine() {
  const config = configuration();
  stopped();
  const { client, db, marker } = await connect(config);
  const output = path.join(directory, 'refinements.private.ejson');
  try {
    await preserve(config, client);
    assert.equal(marker.seedState, 'complete');
    if (fs.existsSync(output)) {
      const receipt = privateFiles.read(output);
      assert.equal(
        receipt.state,
        'complete',
        'Interrupted refinement preparation requires inspection; never replay it automatically.',
      );
      assert.equal(
        await db
          .collection('competitions')
          .countDocuments({ _id: { $in: Object.values(receipt.competitions) } }),
        4,
        'Retained receipt belongs to earlier fixtures. Archive it explicitly before preparing another generation; never overwrite it.',
      );
      console.log(
        'Additional fixtures already recorded; retained without replay. See REFINEMENTS.private.md.',
      );
      return;
    }
    // Reserve before domain operations; an interrupted attempt requires inspection,
    // never automatic replay or deletion of the existing acceptance environment.
    privateFiles.write(output, { state: 'preparing', startedAt: new Date().toISOString() });
    const result = await require('./refinements.cjs').refinements(
      config,
      db,
      privateFiles.read(manifestFile),
    );
    privateFiles.write(output, { state: 'complete', ...result }, { replace: true });
    const instructions = `# Feature 4 refinement acceptance\n\nAdditional fixtures prepared ${result.preparedAt}; existing accounts, manual activity and competitions retained. Credentials/codes remain in ACCEPTANCE.private.md.\n\n1. Sign in as Alex at http://localhost:4200. Competitions → Active: Refinement · One goal from victory and Double celebration are at 1/2 validated goals. Open Goals, find **${result.goalTitle}**, and validate it normally. Expect two queued trophy celebrations with View competition links; polling/reload must not replay them.\n2. Shared leaders compares Alex and ${result.friendNames[0]} at one goal; Fresh focus challenge starts at zero. Leave this challenge to test leaving; at least two others remain.\n3. Use Add friend → email or code → Send request directly. Use separate browser profiles for the six existing accounts. Self/duplicate errors are toasts and preserve input; changing method/value dismisses old feedback. Cancel a pending outgoing request; recipient sees a named cancellation and no old Accept/Decline actions. No cancellation email is sent. Existing manual relationships are not reset: choose an unconnected pair or cancel a pending outgoing request before reusing it.\n4. Mailpit http://localhost:8025 contains newly branded competition invitations and a friend request from ${result.mailPair.sender} to ${result.mailPair.recipient} (${result.mailPair.recipientEmail}), followed by an in-app cancellation only (no external delivery). Create/send a request to an eligible synthetic account to inspect branded friend mail. No sign-in/acceptance tokens are embedded in social emails; normal authenticated routes preserve safe return destinations.\n5. Leave a drawer/editor open across multiple 30-second polls; content, scroll, tabs and unsaved text remain stable. Another account's new request/result updates silently.\n6. Check notification order, top drawer actions, direct creation/partial invitation recovery, comparative bars and both themes/mobile.\n\nTo reuse: node scripts/social-acceptance/cli.cjs use. To restore normal UX demo: node scripts/social-acceptance/cli.cjs normal. refine is additive/idempotent; it never resets old fixtures. An interrupted preparing receipt must be inspected rather than retried.\n`;
    fs.writeFileSync(path.join(directory, 'REFINEMENTS.private.md'), instructions, {
      flag: 'wx',
      mode: 0o600,
    });
    await preserve(config, client);
    console.log(
      'Additional goal-victory/tie/zero fixtures prepared; original acceptance history retained. See REFINEMENTS.private.md.',
    );
  } finally {
    await client.close();
  }
}
async function main() {
  assertRuntime();
  const command = process.argv[2],
    commands = { seed, start, serve, stop, use, normal, reset, deadline, verify, refine };
  assert.ok(
    Object.hasOwn(commands, command),
    'Use seed|use|start|stop|normal|reset|deadline|verify|refine',
  );
  assert.ok(
    process.argv.length === (['reset', 'deadline'].includes(command) ? 4 : 3),
    'Unexpected arguments refused',
  );
  if (['seed', 'reset', 'deadline', 'refine'].includes(command)) {
    configuration(command === 'seed');
    const lock = path.join(directory, 'operation.lock');
    const descriptor = fs.openSync(lock, 'wx', 0o600);
    fs.writeFileSync(descriptor, String(process.pid));
    fs.closeSync(descriptor);
    try {
      await commands[command]();
    } finally {
      if (fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === String(process.pid))
        fs.unlinkSync(lock);
    }
  } else await commands[command]();
}
if (require.main === module)
  main().catch((e) => {
    console.error(
      JSON.stringify({
        event: 'social_acceptance_refused',
        stage: e.stage ?? null,
        error: e.code ?? e.name ?? 'Error',
        http: /HTTP (\d+)/.exec(e.message ?? '')?.[1] ?? null,
        code: /"code":"([A-Z_]+)"/.exec(e.message ?? '')?.[1] ?? null,
      }),
    );
    process.exitCode = 1;
  });
module.exports = { main, seed, verify, reset, environment, configuration };

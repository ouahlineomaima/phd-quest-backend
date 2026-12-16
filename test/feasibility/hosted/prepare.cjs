/* Local packaging only. Creates fresh experimental keys; never prints them. */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
function prepare() {
  const root = path.resolve(__dirname, '../../..');
  const publicFile = path.join(__dirname, 'run.public.json');
  if (fs.existsSync(publicFile)) throw Error('RUN_ALREADY_PREPARED');
  const runId = randomUUID(),
    run8 = runId.slice(0, 8);
  const profile = {
    runId,
    run8,
    branch: 'experiment/f6-61b-' + run8,
    pages: 'phdq-f6-61b-' + run8,
    workspace: 'phdq-f6-61b-' + run8,
    render: 'phdq-f6-61b-api-' + run8,
    atlasProject: 'phdq-f6-61b-' + run8,
    atlasCluster: 'f6-experiment',
    database: 'phdq_f6_61b_' + run8,
    databaseUser: 'f6_61b_rw_' + run8,
  };
  const directory = path.join(root, '.artifacts/feature-6-hosted', run8);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') {
    const sid = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        '[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
      ],
      { encoding: 'utf8' },
    ).trim();
    if (!/^S-1-5-21-[\d-]+$/.test(sid)) throw Error('OWNER_SID_UNAVAILABLE');
    execFileSync(
      'icacls.exe',
      [directory, '/inheritance:r', '/grant:r', '*' + sid + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
      { stdio: 'pipe' },
    );
  }
  const settings = {
    HOSTED_EXECUTION_APPROVED: false,
    F6_EXPERIMENT_ENABLED: 'false',
    F6_RUN_ID: runId,
    F6_DB_NAME: profile.database,
    F6_ATLAS_HOST: 'REPLACE_WITH_NEW_CLUSTER_HOST',
    F6_MONGODB_URI: 'REPLACE_WITH_SCOPED_NEW_CLUSTER_URI',
    F6_PUBLIC_ORIGIN: 'https://' + profile.pages + '.pages.dev',
    F6_API_ORIGIN: 'https://' + profile.render + '.onrender.com',
    ...Object.fromEntries(
      ['F6_EDGE_KEY', 'F6_CLIENT_KEY_A', 'F6_CLIENT_KEY_B', 'F6_CONTROL_KEY'].map((key) => [
        key,
        randomBytes(32).toString('hex'),
      ]),
    ),
  };
  fs.writeFileSync(path.join(directory, 'config.private.json'), JSON.stringify(settings, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  fs.writeFileSync(
    path.join(directory, 'manifest.private.json'),
    JSON.stringify(
      {
        ...profile,
        status: 'PACKAGING_ONLY',
        freeQuotaConfirmed: false,
        maxAdditionalCost: 0,
        resourceIds: {
          pages: null,
          renderWorkspace: null,
          renderService: null,
          atlasProject: null,
          atlasCluster: null,
        },
        actualOrigins: null,
        allowedAtlasCidrs: [],
        publication: null,
        measurements: 'NOT_EXECUTED',
      },
      null,
      2,
    ),
    { flag: 'wx', mode: 0o600 },
  );
  fs.writeFileSync(publicFile, JSON.stringify(profile, null, 2) + '\n', { flag: 'wx' });
  console.log(
    JSON.stringify({ ...profile, privateDirectory: directory, secretsPrinted: false }, null, 2),
  );
}
if (require.main === module) {
  try {
    prepare();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

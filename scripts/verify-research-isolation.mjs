import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('./runtime.cjs').assertRuntime();
const root = fileURLToPath(new URL('../', import.meta.url));
const options = process.argv.slice(2);
if (options.some((option) => !['--no-build', '--full'].includes(option)))
  throw new Error('Use --no-build and/or --full.');
// The seed is never written; each harness reserves and proves its own UUID database.
const seed = new URL(process.env.AUTH_TEST_MONGODB_URI ?? '');
if (
  seed.protocol !== 'mongodb:' ||
  !['127.0.0.1', 'localhost', 'mongodb'].includes(seed.hostname) ||
  seed.pathname !== '/phd_quest_auth_test' ||
  seed.searchParams.has('dbName')
)
  throw new Error('Explicit local AUTH_TEST_MONGODB_URI with phd_quest_auth_test is required.');
for (const field of ['API_BASE_URL', 'PROGRESS_TEST_BASE_URL', 'RESEARCH_TEST_BASE_URL'])
  if (process.env[field]) throw new Error('External API overrides are refused.');
function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'test', MONGODB_URI: seed.href },
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (!options.includes('--no-build')) {
  run(['node_modules/@nestjs/cli/bin/nest.js', 'build']);
  run(['node_modules/typescript/bin/tsc', '-p', 'tsconfig.auth.json']);
}
run([
  '--test',
  '--test-concurrency=2',
  'test/auth/{unit,providers,integration}.test.cjs',
  'test/workspaces/{unit,integration}.test.cjs',
  'test/research-isolation/*.test.cjs',
  'test/plans/*.test.cjs',
  'test/plans/{planning,unified-goals}.integration.cjs',
  'test/focus/*.test.cjs',
  'test/focus/{timer.integration,focus.check}.cjs',
  'test/progress/*.test.cjs',
  'test/progress/transactions.check.cjs',
  'test/backup/restore.check.cjs',
  'test/meetings/meetings.check.cjs',
  'test/skills/skills.test.cjs',
  'test/research/{goals,roadmap,roadmap-import,connected-progress,preparation-camp,achievements}.check.cjs',
  ...(options.includes('--full')
    ? [
        'test/unit/*.test.cjs',
        'test/http/*.test.cjs',
        'test/contracts/*.test.cjs',
        'test/meetings/time.test.cjs',
        'test/research/dashboard.test.cjs',
        'test/stage3/diagnostics.test.cjs',
        'test/stage4/*.test.cjs',
        'test/integration/*.integration.cjs',
        'test/stage4/*.integration.cjs',
        'test/safety/{stage1,stage2,smoke-cleanup}.test.cjs',
        'test/stage3/compatibility.test.cjs',
        'test/research/api.check.cjs',
        'test/progress/api.check.cjs',
      ]
    : []),
]);
if (options.includes('--full')) {
  const { randomUUID } = await import('node:crypto');
  const smoke = new URL(seed);
  smoke.pathname = '/phd_quest_smoke_' + randomUUID().replaceAll('-', '');
  process.env.SMOKE_MONGODB_URI = smoke.href;
  run(['test/plans/api.smoke.cjs', '--isolated']);
}

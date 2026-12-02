const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { parseEnv } = require('node:util');
const privatePath =
  /(?:^|\/)(?:\.artifacts|\.wrangler|node_modules|dist-auth|dist|backups|dump|recovery)(?:\/|$)|(?:^|\/)(?:\.env(?:\.|$)(?!.*example$)|\.dev\.vars(?:\.|$))|\.(?:bson|archive|pem|key|pqrec|enc|private\.[^/]+)$/i;
function findings(text, known = []) {
  const rules = [
    ['private-key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
    ['google-secret', /GOCSPX-[A-Za-z0-9_-]{20,}/],
    ['github-token', /gh[pousr]_[A-Za-z0-9]{24,}/],
    ['github-fine-token', /github_pat_[A-Za-z0-9_]{50,}/],
    ['resend-key', /\bre_[A-Za-z0-9]{24,}/],
    [
      'configured-key-literal',
      /AUTH_(?:ENCRYPTION_KEY|RATE_KEY|PROXY_SECRET)\s*[:=]\s*['"]?[a-f0-9]{64}\b/i,
    ],
  ];
  const result = rules.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  if (known.some((value) => text.includes(value))) result.push('local-secret-value');
  for (const match of text.matchAll(/mongodb(?:\+srv)?:\/\/([^\s:/]+):([^\s@]+)@/g))
    if (
      !/^(?:synthetic|fixture|<[^>]+>|USER)$/i.test(match[1]) &&
      !/[<>]/.test(match[2]) &&
      !(match[1] === 'PRIVATE_AUTH' && match[2] === 'PRIVATE_TOKEN')
    )
      result.push('credential-uri');
  return [...new Set(result)];
}
function main() {
  const gitArgs = [
    '-c',
    `safe.directory=${process.cwd().replaceAll('\\', '/')}`,
    '-c',
    'core.quotePath=false',
  ];
  const git = (...args) =>
    execFileSync('git', [...gitArgs, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const configFile = path.resolve(__dirname, '../infra/.env.auth');
  const local = fs.existsSync(configFile) ? parseEnv(fs.readFileSync(configFile, 'utf8')) : {};
  const known = [
    'AUTH_ENCRYPTION_KEY',
    'AUTH_RATE_KEY',
    'AUTH_RESEND_API_KEY',
    'AUTH_GOOGLE_CLIENT_SECRET',
  ]
    .map((key) => local[key])
    .filter((value) => value?.length >= 16);
  const failures = [];
  for (const rule of findings(git('log', '--format=%B', 'origin/main..HEAD'), known))
    failures.push({ file: 'commit-messages', rule });
  const objects = git('rev-list', '--objects', 'origin/main..HEAD')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ id: line.slice(0, 40), name: line.slice(41) }));
  for (const { name } of objects)
    if (privatePath.test(name)) failures.push({ file: name, rule: 'private-artifact-path' });
  const metadata = execFileSync('git', [...gitArgs, 'cat-file', '--batch-check'], {
    input: objects.map((row) => row.id).join('\n') + '\n',
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
    .trim()
    .split('\n');
  const textFiles =
    /\.(?:[cm]?js|ts|json|ya?ml|md|toml|html|scss|css|txt|example|ps1|sh)$|(?:Dockerfile|\.gitignore|\.dockerignore|\.nvmrc)$/i;
  const selected = objects.filter(
    (row, index) =>
      metadata[index]?.split(' ')[1] === 'blob' &&
      Number(metadata[index]?.split(' ')[2]) <= 5 * 1024 * 1024 &&
      textFiles.test(row.name),
  );
  const contents = execFileSync('git', [...gitArgs, 'cat-file', '--batch'], {
    input: selected.map((row) => row.id).join('\n') + '\n',
    maxBuffer: 128 * 1024 * 1024,
  });
  let offset = 0;
  for (const row of selected) {
    const end = contents.indexOf(10, offset),
      header = contents.subarray(offset, end).toString().split(' '),
      size = Number(header[2]);
    const body = contents.subarray(end + 1, end + 1 + size);
    offset = end + size + 2;
    for (const rule of findings(body.toString('utf8'), known))
      failures.push({ file: row.name, object: row.id.slice(0, 12), rule });
  }
  const current = git('ls-files', '--cached', '--others', '--exclude-standard')
    .trim()
    .split('\n')
    .filter(Boolean);
  let workingText = 0;
  for (const file of current) {
    if (privatePath.test(file)) failures.push({ file, rule: 'private-artifact-path' });
    if (!textFiles.test(file) || !fs.existsSync(file) || fs.statSync(file).size > 5 * 1024 * 1024)
      continue;
    workingText++;
    for (const rule of findings(fs.readFileSync(file, 'utf8'), known))
      failures.push({ file, rule });
  }
  console.log(
    JSON.stringify(
      {
        outgoingCommits: Number(git('rev-list', '--count', 'origin/main..HEAD')),
        historicalTextBlobs: selected.length,
        workingTextFiles: workingText,
        localSecretComparison: known.length > 0,
        findings: failures,
      },
      null,
      2,
    ),
  );
  if (failures.length) process.exitCode = 1;
}
if (require.main === module) main();
module.exports = { findings };

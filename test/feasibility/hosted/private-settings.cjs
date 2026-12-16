/* Writes only into this run's ignored, restricted directory; outputs paths, never values. */
const fs = require('node:fs'),
  path = require('node:path');
const { profile, check } = require('./config.cjs');
const directory = path.resolve(__dirname, '../../../.artifacts/feature-6-hosted', profile.run8);
const file = path.join(directory, 'config.private.json'),
  config = JSON.parse(fs.readFileSync(file, 'utf8'));
check(config.F6_RUN_ID === profile.runId, 'RUN_MISMATCH');
const renderKeys = [
  'F6_EXPERIMENT_ENABLED',
  'F6_RUN_ID',
  'F6_DB_NAME',
  'F6_ATLAS_HOST',
  'F6_MONGODB_URI',
  'F6_PUBLIC_ORIGIN',
  'F6_EDGE_KEY',
  'F6_CLIENT_KEY_A',
  'F6_CLIENT_KEY_B',
  'F6_CONTROL_KEY',
];
const pagesKeys = [
  'F6_RUN_ID',
  'F6_PUBLIC_ORIGIN',
  'F6_API_ORIGIN',
  'F6_EDGE_KEY',
  'F6_CLIENT_KEY_A',
  'F6_CLIENT_KEY_B',
  'F6_CONTROL_KEY',
];
for (const [name, keys] of [
  ['render.private.env', renderKeys],
  ['pages.private.env', pagesKeys],
]) {
  check(
    keys.every((key) => typeof config[key] === 'string' && !/[\r\n]/.test(config[key])),
    'SINGLE_LINE_SETTINGS_REQUIRED',
  );
  fs.writeFileSync(
    path.join(directory, name),
    keys.map((key) => key + '=' + config[key]).join('\n') + '\n',
    { mode: 0o600 },
  );
}
console.log(
  JSON.stringify({
    privateSettingsDirectory: directory,
    valuesPrinted: false,
    note: 'Edit placeholders privately, rerun this helper, and copy values only to the temporary resources.',
  }),
);

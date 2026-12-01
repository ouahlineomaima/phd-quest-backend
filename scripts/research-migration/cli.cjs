const { parseArgs } = require('node:util');
const path = require('node:path');
const fs = require('node:fs');
const { MongoClient } = require('mongodb');
const { assertRuntime } = require('../runtime.cjs');
const { requireThat, RESEARCH } = require('./common.cjs');
const { createPair, cleanupPair, createInspectionProof } = require('./safety.cjs');
const { snapshot } = require('./snapshot.cjs');
const { restoreBackups } = require('./recovery.cjs');
const files = require('./private-files.cjs');
const engine = require('./engine.cjs');
const usage =
  'Offline migration CLI. Commands: create, restore, prepare-inspection, inspect, preview, confirm, confirm-real, confirm-rollback, execute, verify, status, rollback, cleanup. Options: --out <private file>, --proof <private file>, --backups <verified recovery directory>, --binding <explicit private IDs>, --preview <signed file>, --confirmation <signed file>, --authorization <explicit private Mission 3 decision>, --digest <approved preview SHA-256>, --source <read-only DB>, --destination <read-only DB>. Connection: MIGRATION_MONGODB_URI (local existing replica set only). Real migration and rollback require separate signed decisions and verified recovery. Restore/cleanup remain permanently rehearsal-only.';
async function main() {
  assertRuntime();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    strict: true,
    options: Object.fromEntries(
      [
        'out',
        'proof',
        'backups',
        'binding',
        'preview',
        'confirmation',
        'authorization',
        'digest',
        'source',
        'destination',
      ].map((k) => [k, { type: 'string' }]),
    ),
  });
  const [command] = positionals;
  if (!command || command === 'help') {
    console.log(usage);
    return;
  }
  requireThat(positionals.length === 1, 'INVALID_COMMAND');
  const allowed = [
    'create',
    'prepare-inspection',
    'restore',
    'inspect',
    'preview',
    'confirm',
    'confirm-real',
    'confirm-rollback',
    'execute',
    'verify',
    'status',
    'rollback',
    'cleanup',
  ];
  requireThat(allowed.includes(command), 'INVALID_COMMAND');
  requireThat(values.out, 'PRIVATE_OUTPUT_REQUIRED');
  files.privateDirectory(path.dirname(path.resolve(values.out)));
  requireThat(!fs.existsSync(path.resolve(values.out)), 'OUTPUT_ALREADY_EXISTS');
  const uri = process.env.MIGRATION_MONGODB_URI;
  requireThat(uri, 'EXPLICIT_CONNECTION_REQUIRED');
  const url = new URL(uri);
  requireThat(
    url.protocol === 'mongodb:' &&
      ['127.0.0.1', 'localhost'].includes(url.hostname) &&
      url.port === '27017' &&
      !url.username &&
      !url.password &&
      !url.searchParams.has('dbName') &&
      ['/admin', '/'].includes(url.pathname),
    'LOCAL_REPLICA_SET_CONNECTION_REQUIRED',
  );
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try {
    let result;
    if (command === 'prepare-inspection') {
      files.write(values.out, await createInspectionProof(client));
      console.log(
        JSON.stringify({
          operation: command,
          outcome: 'local_read_only_proof_prepared',
          realAuthorizationRequired: true,
        }),
      );
      return;
    }
    if (command === 'create') {
      let first = true;
      const proof = await createPair(client, async (p) => {
        files.write(values.out, p, { replace: !first });
        first = false;
      });
      files.write(values.out, proof, { replace: true });
      console.log(JSON.stringify({ operation: command, outcome: 'owned_pair_created' }));
      return;
    }
    if (command === 'inspect') {
      requireThat(
        values.source === 'phd_quest' && values.destination === 'phd_quest_auth_dev',
        'INSPECTION_NAMES_REQUIRED',
      );
      const bundle = await snapshot(client, [values.source, values.destination]);
      files.write(values.out, bundle);
      console.log(
        JSON.stringify({
          operation: command,
          outcome: 'read_only_snapshot',
          collections: Object.fromEntries(
            Object.entries(bundle.fingerprints).map(([db, cs]) => [db, Object.keys(cs).length]),
          ),
        }),
      );
      return;
    }
    const proof = files.read(values.proof);
    if (command === 'restore') result = await restoreBackups(client, proof, values.backups);
    if (command === 'cleanup') {
      await cleanupPair(client, proof);
      result = { outcome: 'owned_pair_removed' };
    }
    if (command === 'preview')
      result = await engine.preview(client, proof, files.read(values.binding));
    if (command === 'confirm')
      result = engine.confirm(
        proof,
        files.read(values.preview),
        files.read(values.binding),
        values.digest,
      );
    if (['confirm-real', 'confirm-rollback'].includes(command))
      result = engine.confirmReal(
        proof,
        files.read(values.preview),
        files.read(values.authorization),
        command === 'confirm-real' ? 'execute' : 'rollback',
      );
    if (['execute', 'verify', 'status', 'rollback'].includes(command)) {
      const p = files.read(values.preview);
      result =
        command === 'execute'
          ? await engine.execute(client, proof, p, files.read(values.confirmation))
          : command === 'rollback'
            ? await engine.rollback(client, proof, p, files.read(values.confirmation))
            : command === 'status'
              ? await engine.status(client, proof, p)
              : await engine.verify(client, proof, p);
    }
    requireThat(result, 'INVALID_COMMAND');
    files.write(values.out, result);
    console.log(
      JSON.stringify({
        operation: command,
        outcome: result.outcome ?? 'private_result_written',
        ...(command === 'preview'
          ? {
              executable:
                result.payload.executionPolicy === 'isolated-rehearsal' &&
                result.payload.report.errors.length === 0,
              counts: result.payload.report.counts,
              errors: result.payload.report.errors,
            }
          : {}),
        ...(result.verifiedResearchRecords !== undefined
          ? { verifiedResearchRecords: result.verifiedResearchRecords }
          : {}),
        ...(command === 'restore'
          ? {
              collections: result.databases.reduce((n, d) => n + d.collections, 0),
              recordsVerified: result.databases.reduce((n, d) => n + d.recordsVerified, 0),
            }
          : {}),
      }),
    );
  } finally {
    await client.close();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(
      JSON.stringify({
        outcome: 'not_accepted',
        code:
          typeof error.code === 'string' && /^[A-Z_]+$/.test(error.code)
            ? error.code
            : 'DATABASE_OPERATION_FAILED',
        message:
          'No private records or credentials printed. Inspect private inputs and documented preconditions; do not retry an ambiguous commit blindly.',
      }),
    );
    process.exitCode = 1;
  });
module.exports = { main, usage, RESEARCH };

const path = require('node:path');
const { parseArgs } = require('node:util');
const { MongoClient } = require('mongodb');
const files = require('./private-files.cjs');
const { requireThat } = require('./common.cjs');
const engine = require('./atlas-transfer.cjs');
const recovery = require('./atlas-recovery.cjs');
const { atStage, observe, failure, cleanup } = require('./atlas-diagnostics.cjs');

async function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    strict: true,
    options: Object.fromEntries(
      [
        'config',
        'out',
        'pins',
        'proof',
        'preview',
        'decision',
        'approval',
        'recovery',
        'receipt',
        'keys',
        'journal',
      ].map((key) => [key, { type: 'string' }]),
    ),
  });
  const [command] = positionals;
  if (command === 'help' || !command) {
    console.log(
      'Atlas transfer: inspect, prepare, preview, backup, approve, transfer, verify, approve-compensation, compensate. All inputs/outputs are restricted ignored private files; see docs/deployment/RESEARCH-TRANSFER.md. No automatic migration, restore, or retry.',
    );
    return;
  }
  requireThat(
    positionals.length === 1 &&
      [
        'inspect',
        'prepare',
        'preview',
        'backup',
        'approve',
        'transfer',
        'verify',
        'approve-compensation',
        'compensate',
      ].includes(command),
    'INVALID_COMMAND',
  );
  requireThat(v.config && v.out, 'PRIVATE_FILES_REQUIRED');
  const config = files.read(v.config);
  // Synthetic mode is confined to direct test harnesses, never an operator CLI bypass.
  requireThat(config.mode === 'atlas', 'ATLAS_CONFIG_REQUIRED');
  engine.settings(config);
  const fs = require('node:fs');
  files.privateDirectory(path.dirname(path.resolve(v.out)));
  requireThat(!fs.existsSync(v.out), 'OUTPUT_ALREADY_EXISTS');
  const read = (key) => {
    requireThat(v[key], 'MISSING_PRIVATE_INPUT');
    return files.read(v[key]);
  };
  const source = new MongoClient(config.sourceUri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 10000,
    writeConcern: { w: 'majority' },
    monitorCommands: true,
  });
  const target = new MongoClient(config.targetUri, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 10000,
    writeConcern: { w: 'majority' },
    tls: true,
    monitorCommands: true,
  });
  observe(source, 'source');
  observe(target, 'target');
  let primaryError;
  try {
    await atStage('connect-source', () => source.connect());
    await atStage('connect-target', () => target.connect());
    let result;
    if (command === 'inspect') result = await engine.inspect(source, target, config);
    else if (command === 'prepare') {
      const pins = read('pins');
      await engine.assertPins(source, target, config, pins);
      result = engine.createProof(config, pins);
    } else {
      const proof = read('proof'),
        preview = command === 'preview' ? null : read('preview');
      engine.assertProof(config, proof);
      if (command === 'preview') result = await engine.preview(source, target, config, proof);
      else if (command === 'backup') {
        requireThat(v.keys, 'SEPARATE_KEY_DIRECTORY_REQUIRED');
        result = await recovery.prepareRecovery(
          source,
          target,
          config,
          proof,
          preview,
          path.dirname(path.resolve(v.out)),
          v.keys,
        );
      } else if (command === 'approve' || command === 'approve-compensation')
        result = engine.approve(
          proof,
          preview,
          read('decision'),
          command === 'approve' ? 'transfer' : 'compensate',
          command === 'approve' ? undefined : read('receipt'),
        );
      else if (command === 'transfer') {
        requireThat(v.journal, 'JOURNAL_REQUIRED');
        result = await engine.transfer(
          source,
          target,
          config,
          proof,
          preview,
          read('approval'),
          read('recovery'),
          v.journal,
        );
      } else if (command === 'verify')
        result = await engine.verifyTransfer(source, target, config, proof, read('receipt'));
      else
        result = await engine.compensate(
          source,
          target,
          config,
          proof,
          preview,
          read('receipt'),
          read('approval'),
        );
    }
    await atStage('write-output', () => files.write(v.out, result));
    // No connection strings, identifiers, email addresses, hashes or key material.
    console.log(
      JSON.stringify({ command, outputWritten: true, ...(command === 'verify' ? result : {}) }),
    );
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    await cleanup(primaryError, [
      ['close-source', () => source.close()],
      ['close-target', () => target.close()],
    ]);
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(JSON.stringify(failure(error)));
    process.exitCode = 1;
  });
module.exports = { main };

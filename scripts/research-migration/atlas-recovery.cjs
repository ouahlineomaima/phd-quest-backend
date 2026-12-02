const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { MongoClient } = require('mongodb');
const { BSON, requireThat, canonical, hash, decode } = require('./common.cjs');
const files = require('./private-files.cjs');
const envelope = require('./recovery-envelope.cjs');
const engine = require('./atlas-transfer.cjs');

async function openBackup(record, work) {
  const temporary = path.join(
    files.privateDirectory(path.dirname(record.encrypted)),
    randomBytes(16).toString('hex') + '.decrypted.private.ejson',
  );
  try {
    requireThat(
      (await envelope.fileHash(record.encrypted)) === record.sha256,
      'ENCRYPTED_BACKUP_CHANGED',
    );
    await envelope.decrypt(record.encrypted, temporary, record.keyFile);
    const value = files.read(temporary);
    requireThat(
      hash(value) === record.payloadDigest && value.fingerprint === record.fingerprint,
      'BACKUP_MANIFEST_CHANGED',
    );
    return await work(value);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
async function backup(bundle, root, keys, prefix) {
  files.privateDirectory(root);
  files.privateDirectory(keys);
  requireThat(fs.realpathSync(root) !== fs.realpathSync(keys), 'SEPARATE_KEY_DIRECTORY_REQUIRED');
  const plain = path.join(root, prefix + '.plaintext.private.ejson');
  const encrypted = path.join(root, prefix + '.encrypted');
  const keyFile = path.join(keys, prefix + '.key.private.ejson');
  requireThat(
    Buffer.byteLength(BSON.EJSON.stringify(bundle, { relaxed: false })) <= 32 * 1024 * 1024,
    'BACKUP_SIZE_LIMIT',
  );
  let created = false;
  try {
    files.write(plain, bundle);
    created = true;
    const result = await envelope.encrypt(plain, encrypted, keyFile);
    const record = {
      encrypted,
      keyFile,
      sha256: result.ciphertextSHA256,
      payloadDigest: hash(bundle),
      fingerprint: bundle.fingerprint,
    };
    await openBackup(record, async () => {});
    return record;
  } finally {
    if (created && fs.existsSync(plain)) fs.unlinkSync(plain);
  }
}
// Restores only into a newly reserved, random, loopback rehearsal database.
// This is deliberately not a persistent restore/rollback command.
async function restoreVerify(sourceUri, bundle) {
  const uri = new URL(sourceUri);
  requireThat(
    uri.protocol === 'mongodb:' && uri.hostname === '127.0.0.1' && uri.port === '27017',
    'LOCAL_RESTORE_ONLY',
  );
  const name = 'phd_quest_atlas_restore_' + randomBytes(16).toString('hex');
  uri.pathname = '/' + name;
  const client = new MongoClient(uri.href, {
    maxPoolSize: 2,
    serverSelectionTimeoutMS: 5000,
    writeConcern: { w: 'majority' },
  });
  const owner = randomBytes(32).toString('hex');
  let reserved = false;
  try {
    await client.connect();
    const db = client.db(name);
    requireThat((await db.listCollections().toArray()).length === 0, 'RESTORE_TARGET_NOT_EMPTY');
    await db.collection('_test_owner').insertOne({ _id: owner });
    reserved = true;
    for (const entry of bundle.catalogs) {
      requireThat(
        /^[a-z_][a-z0-9_]*$/.test(entry.name) && entry.name !== '_test_owner',
        'UNSAFE_BACKUP_COLLECTION',
      );
      await db.createCollection(entry.name, entry.options ?? {});
      const indexes = entry.indexes
        .filter((i) => i.name !== '_id_')
        .map((i) => {
          const { ns, v, ...rest } = i;
          return rest;
        });
      if (indexes.length) await db.command({ createIndexes: entry.name, indexes });
    }
    const session = client.startSession();
    try {
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      });
      for (const entry of bundle.catalogs) {
        const rows = bundle.rows[entry.name];
        if (rows.length)
          await db.collection(entry.name).insertMany(
            rows.map((hex) => decode(Buffer.from(hex, 'hex'))),
            { session, ordered: true },
          );
      }
      const actual = await engine.capture(client, name, session);
      requireThat(engine.sameRows(actual.rows, bundle.rows), 'RESTORE_BSON_MISMATCH');
      const contract = (catalogs) =>
        catalogs.map((c) => ({
          name: c.name,
          options: c.options,
          indexes: c.indexes
            .map((i) => {
              const { ns, v, ...rest } = i;
              return { ...rest, key: Object.entries(i.key) };
            })
            .sort((a, b) => a.name.localeCompare(b.name)),
        }));
      requireThat(
        canonical(contract(actual.catalogs)) === canonical(contract(bundle.catalogs)),
        'RESTORE_INDEX_MISMATCH',
      );
      await session.commitTransaction();
    } catch (error) {
      if (session.inTransaction()) await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
    return { rawBsonVerified: true, indexesVerified: true };
  } finally {
    try {
      if (reserved) {
        requireThat(
          /^phd_quest_atlas_restore_[a-f0-9]{32}$/.test(name) &&
            (await client.db(name).collection('_test_owner').findOne({ _id: owner })),
          'RESTORE_CLEANUP_OWNERSHIP_REQUIRED',
        );
        await client.db(name).dropDatabase();
      }
    } finally {
      await client.close();
    }
  }
}
async function prepareRecovery(sourceClient, targetClient, config, proof, preview, root, keys) {
  engine.assertProof(config, proof);
  const p = engine.verify(proof, preview, 'atlas-preview-v1');
  await engine.assertPins(sourceClient, targetClient, config, proof.pins);
  const cfg = engine.settings(config),
    records = {};
  for (const [role, client, name, expected] of [
    ['source', sourceClient, cfg.sourceName, p.sourceFingerprint],
    ['target', targetClient, cfg.targetName, p.targetFingerprint],
  ]) {
    const bundle = await engine.capture(client, name);
    requireThat(bundle.fingerprint === expected, 'BACKUP_BASELINE_CHANGED');
    records[role] = await backup(bundle, root, keys, proof.runId + '-' + role);
    await openBackup(records[role], (value) => restoreVerify(config.sourceUri, value));
  }
  return engine.signed(proof, {
    kind: 'atlas-recovery-v1',
    runId: proof.runId,
    createdAt: new Date(),
    previewDigest: preview.digest,
    sourceFingerprint: p.sourceFingerprint,
    targetFingerprint: p.targetFingerprint,
    restoreVerified: true,
    records,
  });
}
async function verifyRecoveryFiles(proof, recovery) {
  const r = engine.verify(proof, recovery, 'atlas-recovery-v1');
  for (const role of ['source', 'target']) await openBackup(r.records[role], async () => {});
}
module.exports = { openBackup, backup, restoreVerify, prepareRecovery, verifyRecoveryFiles };

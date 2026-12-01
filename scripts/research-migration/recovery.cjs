const fs = require('node:fs');
const path = require('node:path');
const { BSON, hash, requireThat, canonical, decode } = require('./common.cjs');
const { assertOwned } = require('./safety.cjs');
const { snapshot } = require('./snapshot.cjs');
function verifyBackupFiles(directory) {
  const root = fs.realpathSync(directory),
    sums = fs.readFileSync(path.join(root, 'SHA256SUMS.private.txt'), 'utf8').trim().split(/\r?\n/);
  requireThat(sums.length > 0, 'BACKUP_CHECKSUMS_REQUIRED');
  for (const line of sums) {
    requireThat(/^[a-f0-9]{64} {2}.+$/.test(line), 'INVALID_CHECKSUM_MANIFEST');
    const relative = line.slice(66),
      file = fs.realpathSync(path.resolve(root, relative));
    requireThat(file.startsWith(root + path.sep), 'UNSAFE_BACKUP_PATH');
    requireThat(hash(fs.readFileSync(file)) === line.slice(0, 64), 'BACKUP_CHECKSUM_MISMATCH');
  }
  const manifest = BSON.EJSON.parse(
    fs.readFileSync(path.join(root, 'backup-manifest.private.ejson'), 'utf8'),
    { relaxed: true },
  );
  requireThat(
    canonical(Object.keys(manifest.databases).sort()) ===
      canonical(['phd_quest', 'phd_quest_auth_dev']),
    'BACKUP_DATABASES_INVALID',
  );
  return {
    root,
    manifest,
    checksumFilesVerified: sums.length,
    checksumManifestSHA256: hash(fs.readFileSync(path.join(root, 'SHA256SUMS.private.txt'))),
  };
}
function split(bytes) {
  const rows = [];
  let offset = 0;
  while (offset < bytes.length) {
    requireThat(offset + 4 <= bytes.length, 'INVALID_BSON_STREAM');
    const size = bytes.readInt32LE(offset);
    requireThat(size >= 5 && offset + size <= bytes.length, 'INVALID_BSON_STREAM');
    rows.push(bytes.subarray(offset, offset + size));
    offset += size;
  }
  return rows;
}
async function restoreBackups(client, proof, directory, { syntheticDestination = false } = {}) {
  await assertOwned(client, proof);
  const verified = verifyBackupFiles(directory),
    report = [];
  for (const [original, target] of [
    ['phd_quest', proof.source],
    ['phd_quest_auth_dev', proof.destination],
  ]) {
    const entries = Object.entries(verified.manifest.databases[original]),
      db = client.db(target);
    requireThat(
      (await db.listCollections().toArray()).every((c) =>
        ['_migration_owner', '_test_owner'].includes(c.name),
      ),
      'RESTORE_DESTINATION_NOT_EMPTY',
    );
    for (const [name, entry] of entries) {
      requireThat(
        /^[a-z_][a-z0-9_]*$/.test(name) &&
          !name.startsWith('system.') &&
          !['_migration_owner', '_test_owner'].includes(name),
        'UNSAFE_COLLECTION_NAME',
      );
      await db.createCollection(name, entry.catalog.options ?? {});
      const indexes = entry.catalog.indexes
        .filter((i) => i.name !== '_id_')
        .map((i) => {
          const copy = { ...i };
          delete copy.ns;
          return copy;
        });
      if (indexes.length) await db.command({ createIndexes: name, indexes });
    }
    const session = client.startSession();
    let count = 0;
    try {
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        maxCommitTimeMS: 10000,
      });
      for (const [name, entry] of entries) {
        const file = fs.realpathSync(path.join(verified.root, 'backups', original, name + '.bson'));
        requireThat(file.startsWith(verified.root + path.sep), 'UNSAFE_BACKUP_PATH');
        const bytes = fs.readFileSync(file),
          rows = split(bytes);
        requireThat(
          hash(bytes) === entry.sha256 && rows.length === entry.count,
          'BACKUP_CHECKSUM_MISMATCH',
        );
        if (original === 'phd_quest_auth_dev' && syntheticDestination) continue;
        if (rows.length)
          await db.collection(name).insertMany(rows.map(decode), { session, ordered: true });
        const restored = await db
          .collection(name)
          .find({}, { session, raw: true })
          .sort({ _id: 1 })
          .toArray();
        requireThat(
          restored.length === rows.length && hash(Buffer.concat(restored)) === entry.sha256,
          'RESTORE_BSON_MISMATCH',
        );
        count += rows.length;
      }
      await session.commitTransaction();
    } catch (error) {
      if (session.inTransaction()) await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
    const actual = await snapshot(client, [target]);
    for (const [name, entry] of entries) {
      const c = actual.catalogs[target].find((c) => c.name === name);
      requireThat(
        canonical(c.options) === canonical(entry.catalog.options),
        'RESTORE_OPTIONS_MISMATCH',
      );
      const index = (i) => canonical({ ...i, key: Object.entries(i.key) });
      requireThat(
        canonical(c.indexes.map(index).sort()) ===
          canonical(entry.catalog.indexes.map(index).sort()),
        'RESTORE_INDEX_MISMATCH',
      );
      requireThat(
        canonical(c.info.uuid) !== canonical(entry.catalog.info.uuid),
        'RESTORE_UUID_NOT_RECREATED',
      );
    }
    report.push({
      role: original === 'phd_quest' ? 'source' : 'destination',
      collections: entries.length,
      recordsVerified: count,
      indexes: entries.reduce((n, [, e]) => n + e.catalog.indexes.length, 0),
      rawBsonIdentical: !(original === 'phd_quest_auth_dev' && syntheticDestination),
      syntheticAuthenticationDestination: original === 'phd_quest_auth_dev' && syntheticDestination,
    });
  }
  return {
    checksumFilesVerified: verified.checksumFilesVerified,
    checksumManifestSHA256: verified.checksumManifestSHA256,
    databases: report,
  };
}
module.exports = { verifyBackupFiles, restoreBackups };

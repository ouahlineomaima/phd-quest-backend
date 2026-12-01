const { hash, requireThat, MARKER } = require('./common.cjs');
const INTERNAL = new Set([MARKER, '_test_owner']);
function catalogSignature(collections) {
  return hash(
    collections.map((c) => ({
      ...c,
      indexes: c.indexes.map((i) => ({ ...i, key: Object.entries(i.key) })),
    })),
  );
}
async function catalog(client, name) {
  const collections = (
    await client.db(name).listCollections({}, { promoteValues: false }).toArray()
  )
    .filter((c) => !INTERNAL.has(c.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const c of collections) {
    requireThat(c.type === 'collection', 'UNSUPPORTED_COLLECTION');
    c.indexes = await client
      .db(name)
      .collection(c.name)
      .listIndexes({ promoteValues: false })
      .toArray();
  }
  return collections;
}
async function snapshot(client, names, transactionSession) {
  const before = {};
  for (const name of names) before[name] = await catalog(client, name);
  const session = transactionSession ?? client.startSession({ snapshot: true });
  const data = {},
    fingerprints = {};
  try {
    for (const name of names) {
      data[name] = {};
      fingerprints[name] = {};
      for (const c of before[name]) {
        const rows = await client
          .db(name)
          .collection(c.name)
          .find({}, { session, raw: true })
          .sort({ _id: 1 })
          .toArray();
        requireThat(rows.every(Buffer.isBuffer), 'RAW_BSON_REQUIRED');
        data[name][c.name] = rows;
        fingerprints[name][c.name] = {
          count: rows.length,
          bytes: rows.reduce((n, r) => n + r.length, 0),
          sha256: hash(Buffer.concat(rows)),
        };
      }
    }
    if (!transactionSession) requireThat(session.snapshotTime, 'SNAPSHOT_TIME_REQUIRED');
  } finally {
    if (!transactionSession) await session.endSession();
  }
  for (const name of names)
    requireThat(
      catalogSignature(await catalog(client, name)) === catalogSignature(before[name]),
      'CATALOG_DRIFT',
    );
  return {
    data,
    catalogs: before,
    fingerprints,
    digest: hash({
      fingerprints,
      catalogs: Object.fromEntries(
        Object.entries(before).map(([db, cs]) => [db, catalogSignature(cs)]),
      ),
    }),
    capturedAt: new Date(),
    snapshotTime: session.snapshotTime ?? null,
  };
}
function datasetDigest(bundle, name) {
  return hash({
    data: bundle.fingerprints[name],
    catalog: catalogSignature(bundle.catalogs[name]),
  });
}
module.exports = { catalog, snapshot, datasetDigest, catalogSignature };

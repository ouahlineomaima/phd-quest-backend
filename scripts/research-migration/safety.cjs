const { randomBytes, randomUUID } = require('node:crypto');
const { requireThat, hash, canonical, MARKER, VERSION } = require('./common.cjs');
const sourcePattern = /^phd_quest_f2_source_[a-f0-9]{32}$/;
const destinationPattern = /^phd_quest_auth_test_[a-f0-9]{32}$/;
function validateNames(source, destination) {
  requireThat(
    sourcePattern.test(source) && destinationPattern.test(destination) && source !== destination,
    'PERSISTENT_EXECUTION_DISABLED',
  );
}
async function clusterIdentity(client) {
  const config = await client.db('admin').command({ replSetGetConfig: 1 });
  requireThat(config.config?.settings?.replicaSetId, 'REPLICA_SET_REQUIRED');
  return canonical(config.config.settings.replicaSetId);
}
async function databaseIdentity(client, name, collection) {
  const marker = await client
    .db(name)
    .listCollections({
      name: collection ?? (destinationPattern.test(name) ? '_test_owner' : MARKER),
    })
    .next();
  requireThat(marker?.info?.uuid, 'OWNERSHIP_PROOF_REQUIRED');
  return canonical(marker.info.uuid);
}
async function createInspectionProof(client) {
  const proof = {
    version: VERSION,
    purpose: 'persistent-read-only',
    runId: randomUUID(),
    secret: randomBytes(32).toString('hex'),
    source: 'phd_quest',
    destination: 'phd_quest_auth_dev',
    cluster: await clusterIdentity(client),
    identities: {},
  };
  for (const role of ['source', 'destination'])
    proof.identities[role] = await databaseIdentity(client, proof[role], '_application_control');
  return proof;
}
async function assertReadable(client, proof, session) {
  if (proof?.purpose !== 'persistent-read-only') return assertOwned(client, proof, session);
  requireThat(
    proof.version === VERSION &&
      /^[a-f0-9]{64}$/.test(proof.secret) &&
      proof.source === 'phd_quest' &&
      proof.destination === 'phd_quest_auth_dev',
    'READ_ONLY_PROOF_INVALID',
  );
  requireThat((await clusterIdentity(client)) === proof.cluster, 'CLUSTER_IDENTITY_CHANGED');
  for (const role of ['source', 'destination'])
    requireThat(
      (await databaseIdentity(client, proof[role], '_application_control')) ===
        proof.identities?.[role],
      'DATABASE_IDENTITY_CHANGED',
    );
}
async function assertOwned(client, proof, session) {
  requireThat(
    proof &&
      proof.version === VERSION &&
      typeof proof.secret === 'string' &&
      /^[a-f0-9]{64}$/.test(proof.secret),
    'OWNERSHIP_PROOF_REQUIRED',
  );
  validateNames(proof.source, proof.destination);
  requireThat((await clusterIdentity(client)) === proof.cluster, 'CLUSTER_IDENTITY_CHANGED');
  for (const [role, name] of [
    ['source', proof.source],
    ['destination', proof.destination],
  ]) {
    requireThat(
      (await databaseIdentity(client, name)) === proof.identities?.[role],
      'DATABASE_IDENTITY_CHANGED',
    );
    const marker = await client
      .db(name)
      .collection(role === 'destination' ? '_test_owner' : MARKER)
      .findOne({ _id: proof.runId }, { session });
    requireThat(
      marker?.role === role &&
        marker?.proofHash === hash(proof.secret) &&
        marker?.version === VERSION &&
        marker?.database === name,
      'OWNERSHIP_PROOF_REQUIRED',
    );
  }
}
async function createPair(client, beforeWrite = async () => {}) {
  const suffix = randomBytes(16).toString('hex');
  const proof = {
    version: VERSION,
    runId: randomUUID(),
    secret: randomBytes(32).toString('hex'),
    source: 'phd_quest_f2_source_' + suffix,
    destination: 'phd_quest_auth_test_' + suffix,
    cluster: await clusterIdentity(client),
    identities: {},
  };
  validateNames(proof.source, proof.destination);
  for (const [role, name] of [
    ['source', proof.source],
    ['destination', proof.destination],
  ]) {
    requireThat(
      (await client.db(name).listCollections().toArray()).length === 0,
      'REHEARSAL_NAMESPACE_EXISTS',
    );
    await beforeWrite(proof);
    await client
      .db(name)
      .collection(role === 'destination' ? '_test_owner' : MARKER)
      .insertOne(
        { _id: proof.runId, version: VERSION, database: name, role, proofHash: hash(proof.secret) },
        { writeConcern: { w: 'majority' } },
      );
    proof.identities[role] = await databaseIdentity(client, name);
    await beforeWrite(proof);
  }
  return proof;
}
async function cleanupPair(client, proof) {
  await assertOwned(client, proof);
  // Both markers were validated before either deletion. No prefix-based cleanup.
  for (const name of [proof.source, proof.destination]) await client.db(name).dropDatabase();
}
module.exports = {
  validateNames,
  clusterIdentity,
  databaseIdentity,
  assertOwned,
  createPair,
  cleanupPair,
  createInspectionProof,
  assertReadable,
};

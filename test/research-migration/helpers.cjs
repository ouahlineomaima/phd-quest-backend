const fs = require('node:fs');
const path = require('node:path');
const { MongoClient } = require('mongodb');
const { createPair, cleanupPair } = require('../../scripts/research-migration/safety.cjs');
const { restoreBackups } = require('../../scripts/research-migration/recovery.cjs');
const files = require('../../scripts/research-migration/private-files.cjs');
const { hash, requireThat } = require('../../scripts/research-migration/common.cjs');
const { snapshot } = require('../../scripts/research-migration/snapshot.cjs');
const engine = require('../../scripts/research-migration/engine.cjs');
function settings() {
  const root = files.privateDirectory(process.env.MIGRATION_EVIDENCE_DIR);
  const backups = process.env.MIGRATION_BACKUP_DIR;
  requireThat(backups, 'EXPLICIT_VERIFIED_BACKUP_REQUIRED');
  const uri = process.env.MIGRATION_MONGODB_URI;
  requireThat(
    uri === 'mongodb://127.0.0.1:27017/admin?replicaSet=rs0&directConnection=true',
    'EXPLICIT_LOCAL_CONNECTION_REQUIRED',
  );
  return { root, backups, uri };
}
async function fixture(t, { syntheticDestination = false } = {}) {
  const config = settings(),
    client = new MongoClient(config.uri, {
      writeConcern: { w: 'majority' },
      monitorCommands: true,
    });
  await client.connect();
  let proof,
    proofFile,
    beforeCleanup = async () => {};
  t.after(async () => {
    try {
      await beforeCleanup();
      if (proof) await cleanupPair(client, proof);
    } finally {
      await client.close();
    }
  });
  proof = await createPair(client, async (p) => {
    proof = p;
    proofFile = path.join(config.root, 'proof-' + p.runId + '.private.ejson');
    files.write(proofFile, p, { replace: fs.existsSync(proofFile) });
  });
  files.write(proofFile, proof, { replace: true });
  const recovery = await restoreBackups(client, proof, config.backups, { syntheticDestination });
  files.write(path.join(config.root, proof.runId + '-restore-result.private.ejson'), recovery);
  // Original TTL definitions remain intact. Let already-expired copied security rows expire
  // before signing the baseline; never weaken real execution's exact stale-preview checks.
  if (!syntheticDestination) {
    const deadline = Date.now() + 70000;
    for (;;) {
      let expired = 0;
      for (const collection of ['auth_sessions', 'auth_tokens', 'auth_rate_limits'])
        expired += await client
          .db(proof.destination)
          .collection(collection)
          .countDocuments({ expiresAt: { $lte: new Date() } });
      if (!expired) break;
      requireThat(Date.now() < deadline, 'REHEARSAL_TTL_DID_NOT_SETTLE');
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  let selected;
  if (!syntheticDestination) {
    const approved = files.read(
      path.join(config.backups, 'destination-confirmation.private.ejson'),
    );
    const identities = await client
      .db(proof.destination)
      .collection('auth_identities')
      .find({ _id: { $in: approved.identityRecordIds } })
      .toArray();
    selected = {
      userId: String(approved.userId),
      workspaceId: String(approved.workspaceId),
      membershipId: String(approved.membershipId),
      googleIdentityId: String(identities.find((i) => i.provider === 'google')._id),
      passwordIdentityId: String(identities.find((i) => i.provider === 'password')._id),
    };
  }
  return {
    beforeCleanup(fn) {
      beforeCleanup = fn;
    },
    ...config,
    client,
    proof,
    proofFile,
    recovery,
    selected,
    async prepared() {
      const p = await engine.preview(client, proof, selected);
      requireThat(p.payload.report.errors.length === 0, 'FIXTURE_PREVIEW_FAILED');
      return { p, c: engine.confirm(proof, p, selected, p.digest) };
    },
    async digest() {
      return (await snapshot(client, [proof.source, proof.destination])).digest;
    },
    write(name, value) {
      files.write(path.join(config.root, name), value);
    },
    hash,
  };
}
module.exports = { settings, fixture };

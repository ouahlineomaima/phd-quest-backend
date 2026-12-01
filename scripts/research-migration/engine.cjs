const { randomUUID } = require('node:crypto');
const {
  BSON,
  RESEARCH,
  VERSION,
  requireThat,
  canonical,
  hash,
  decode,
  plain,
  signature,
  equalSignature,
} = require('./common.cjs');
const { assertReadable } = require('./safety.cjs');
const {
  PURPOSES,
  isPersistent,
  validateApproval,
  assertMutationScope,
} = require('./real-execution.cjs');
const { snapshot, datasetDigest, catalogSignature } = require('./snapshot.cjs');
const { inspect, records, transform, graph, projection, binding } = require('./inspection.cjs');
const PREVIEW_LIFETIME_MS = 30 * 60 * 1000;
const TRANSACTION_TIMEOUT_MS = 45000;
function signed(proof, payload) {
  return { payload, digest: hash(payload), signature: signature(proof.secret, payload) };
}
function validatePreview(proof, preview, allowExpired = false) {
  requireThat(
    preview?.payload &&
      equalSignature(preview.signature, signature(proof.secret, preview.payload)) &&
      preview.digest === hash(preview.payload),
    'MODIFIED_PREVIEW',
  );
  const p = preview.payload;
  requireThat(
    p.mappingVersion === VERSION &&
      p.runId === proof.runId &&
      p.source === proof.source &&
      p.destination === proof.destination &&
      p.cluster === proof.cluster &&
      canonical(p.identities) === canonical(proof.identities),
    'PREVIEW_BINDING_CHANGED',
  );
  const age = Date.now() - new Date(p.createdAt).getTime();
  requireThat(
    allowExpired || (Number.isFinite(age) && age >= -5000 && age <= PREVIEW_LIFETIME_MS),
    'EXPIRED_PREVIEW',
  );
  return p;
}
async function preview(client, proof, selected) {
  await assertReadable(client, proof);
  const bundle = await snapshot(client, [proof.source, proof.destination]),
    result = inspect(bundle, proof.source, proof.destination, selected);
  const p = {
    mappingVersion: VERSION,
    executionPolicy: proof.purpose === 'persistent-read-only' ? 'read-only' : 'isolated-rehearsal',
    runId: proof.runId,
    source: proof.source,
    destination: proof.destination,
    cluster: proof.cluster,
    identities: proof.identities,
    selected,
    createdAt: new Date(),
    sourceFingerprint: result.sourceFingerprint,
    destinationFingerprint: result.destinationFingerprint,
    catalogs: bundle.catalogs,
    fingerprints: bundle.fingerprints,
    sourceRevision: result.sourceRevision,
    destinationRevision: result.destinationRevision,
    previousControlHex: bundle.data[proof.destination]._application_control
      ?.find((b) => String(plain(b).workspaceId) === selected.workspaceId)
      ?.toString('hex'),
    report: {
      errors: result.errors,
      relationships: result.relationships,
      counts: result.counts,
      bytes: result.bytes,
      ownership: { workspaceOnlyCollections: 8, userWorkspaceCollections: 4 },
      transactionLimitBytes: 16 * 1024 * 1024,
      transactionLimitRecords: 10000,
    },
  };
  return signed(proof, p);
}
function confirm(proof, previewFile, selected, digest) {
  requireThat(proof.purpose !== 'persistent-read-only', 'PERSISTENT_EXECUTION_DISABLED');
  const p = validatePreview(proof, previewFile);
  requireThat(p.report.errors.length === 0, 'PREVIEW_NOT_EXECUTABLE');
  requireThat(
    canonical(selected) === canonical(p.selected) && digest === previewFile.digest,
    'DESTINATION_CONFIRMATION_MISMATCH',
  );
  return signed(proof, {
    purpose: 'CONFIRM ISOLATED MIGRATION',
    previewDigest: digest,
    selected,
    exclusiveWritersAcknowledged: true,
    confirmedAt: new Date(),
  });
}
function confirmReal(proof, previewFile, authorization, operation = 'execute') {
  validatePreview(proof, previewFile, operation === 'rollback');
  validateApproval(proof, previewFile, authorization, operation);
  requireThat(previewFile.payload.report.errors.length === 0, 'PREVIEW_NOT_EXECUTABLE');
  return signed(proof, {
    purpose: PURPOSES[operation],
    previewDigest: previewFile.digest,
    previewCreatedAt: previewFile.payload.createdAt,
    selected: previewFile.payload.selected,
    authorization,
    exclusiveWritersAcknowledged: true,
    confirmedAt: new Date(),
  });
}
function checkConfirmation(proof, previewFile, confirmation, operation = 'execute') {
  requireThat(
    confirmation?.payload &&
      equalSignature(confirmation.signature, signature(proof.secret, confirmation.payload)) &&
      confirmation.digest === hash(confirmation.payload),
    'DESTINATION_CONFIRMATION_REQUIRED',
  );
  requireThat(
    confirmation.payload.purpose ===
      (isPersistent(proof) ? PURPOSES[operation] : 'CONFIRM ISOLATED MIGRATION') &&
      confirmation.payload.exclusiveWritersAcknowledged === true &&
      confirmation.payload.previewDigest === previewFile.digest &&
      canonical(confirmation.payload.selected) === canonical(previewFile.payload.selected),
    'DESTINATION_CONFIRMATION_MISMATCH',
  );
  if (isPersistent(proof))
    validateApproval(proof, previewFile, confirmation.payload.authorization, operation);
}
function unchanged(bundle, proof, p) {
  requireThat(datasetDigest(bundle, proof.source) === p.sourceFingerprint, 'STALE_SOURCE');
  requireThat(
    datasetDigest(bundle, proof.destination) === p.destinationFingerprint,
    'STALE_DESTINATION',
  );
}
function controlFor(p, receipt) {
  const control = decode(Buffer.from(p.previousControlHex, 'hex'));
  control.revision = p.destinationRevision + (receipt.outcome === 'rolled_back' ? 2 : 1);
  if (receipt.outcome === 'committed')
    control.journeyInitialization = {
      templateVersion: 1,
      source: 'restore',
      initializedAt: receipt.committedAt,
    };
  control.migrationReceipt = receipt;
  return control;
}
function sealReceipt(proof, receipt) {
  const payload = { ...receipt };
  delete payload.signature;
  return { ...payload, signature: signature(proof.secret, payload) };
}
function validReceipt(proof, receipt) {
  if (!receipt) return false;
  const payload = { ...receipt };
  delete payload.signature;
  return equalSignature(receipt.signature, signature(proof.secret, payload));
}
function receiptFor(proof, p, previewFile) {
  return sealReceipt(proof, {
    version: VERSION,
    mappingVersion: VERSION,
    runId: p.runId,
    previewDigest: previewFile.digest,
    sourceFingerprint: p.sourceFingerprint,
    destinationBaseline: p.destinationFingerprint,
    sourceRevision: p.sourceRevision,
    previousRevision: p.destinationRevision,
    userId: new BSON.ObjectId(p.selected.userId),
    workspaceId: new BSON.ObjectId(p.selected.workspaceId),
    committedAt: new Date(),
    outcome: 'committed',
  });
}
async function verify(client, proof, previewFile, { session, strictUnrelated = false } = {}) {
  await assertReadable(client, proof, session);
  const p = validatePreview(proof, previewFile, true),
    bundle = await snapshot(client, [proof.source, proof.destination], session);
  requireThat(datasetDigest(bundle, proof.source) === p.sourceFingerprint, 'SOURCE_CHANGED');
  requireThat(
    Object.keys(p.catalogs).every(
      (db) => catalogSignature(bundle.catalogs[db]) === catalogSignature(p.catalogs[db]),
    ),
    'CATALOG_DRIFT',
  );
  const source = records(bundle, proof.source),
    destination = records(bundle, proof.destination);
  binding(destination, p.selected);
  const control = destination._application_control.find(
      (c) => String(c.workspaceId) === p.selected.workspaceId,
    ),
    receipt = control?.migrationReceipt;
  requireThat(validReceipt(proof, receipt), 'MIGRATION_RECEIPT_MISMATCH');
  requireThat(
    receipt?.runId === p.runId &&
      receipt.previewDigest === previewFile.digest &&
      receipt.outcome === 'committed' &&
      receipt.sourceFingerprint === p.sourceFingerprint &&
      receipt.destinationBaseline === p.destinationFingerprint &&
      Number(receipt.mappingVersion) === VERSION &&
      Number(receipt.version) === VERSION &&
      String(receipt.userId) === p.selected.userId &&
      String(receipt.workspaceId) === p.selected.workspaceId &&
      receipt.committedAt instanceof Date,
    'MIGRATION_RECEIPT_MISMATCH',
  );
  const controlBytes = bundle.data[proof.destination]._application_control.find(
    (b) => String(plain(b).workspaceId) === p.selected.workspaceId,
  );
  requireThat(
    hash(controlBytes) === hash(BSON.serialize(controlFor(p, receipt))),
    'LATER_WORKSPACE_ACTIVITY',
  );
  let verified = 0;
  const scoped = {};
  for (const c of RESEARCH) {
    const imported = bundle.data[proof.destination][c].filter(
        (b) => String(plain(b).workspaceId) === p.selected.workspaceId,
      ),
      expected = bundle.data[proof.source][c].map((b) =>
        BSON.serialize(transform(b, c, p.selected)),
      );
    requireThat(
      imported.length === expected.length &&
        hash(Buffer.concat(imported)) === hash(Buffer.concat(expected)),
      'MIGRATED_RECORD_MISMATCH',
    );
    scoped[c] = imported.map((b) => {
      const doc = plain(b);
      delete doc.workspaceId;
      delete doc.userId;
      return doc;
    });
    verified += imported.length;
    if (strictUnrelated) {
      const others = bundle.data[proof.destination][c].filter(
        (b) => String(plain(b).workspaceId) !== p.selected.workspaceId,
      );
      requireThat(
        hash(Buffer.concat(others)) === p.fingerprints[proof.destination][c].sha256,
        'UNRELATED_RESEARCH_CHANGED',
      );
    }
  }
  requireThat(
    graph(scoped).defects.length === 0 &&
      canonical(projection(source)) === canonical(projection(scoped)),
    'DOMAIN_PROJECTION_CHANGED',
  );
  if (strictUnrelated)
    for (const c of Object.keys(p.fingerprints[proof.destination]).filter(
      (c) => !RESEARCH.includes(c),
    )) {
      const rows = bundle.data[proof.destination][c];
      if (c === '_application_control') {
        const prior = decode(Buffer.from(p.previousControlHex, 'hex'));
        const restored = rows.map((b) =>
          String(plain(b)._id) === String(prior._id) ? Buffer.from(p.previousControlHex, 'hex') : b,
        );
        requireThat(
          hash(Buffer.concat(restored)) === p.fingerprints[proof.destination][c].sha256,
          'UNRELATED_CONTROL_CHANGED',
        );
      } else
        requireThat(
          bundle.fingerprints[proof.destination][c].sha256 ===
            p.fingerprints[proof.destination][c].sha256,
          'AUTHENTICATION_RECORD_CHANGED',
        );
    }
  return {
    outcome: 'verified',
    verifiedResearchRecords: verified,
    identifiersAndBsonPreserved: true,
    relationshipsAndDomainProgressEquivalent: true,
    sourceUnchanged: true,
    unrelatedRecordsVerified: strictUnrelated,
    receipt,
    revision: control.revision,
  };
}
async function execute(client, proof, previewFile, confirmation, hooks = {}) {
  await assertMutationScope(client, proof, confirmation, 'execute');
  const p = validatePreview(proof, previewFile);
  checkConfirmation(proof, previewFile, confirmation);
  requireThat(p.report.errors.length === 0, 'PREVIEW_NOT_EXECUTABLE');
  const control = await client
    .db(proof.destination)
    .collection('_application_control')
    .findOne({ workspaceId: new BSON.ObjectId(p.selected.workspaceId) });
  if (control?.migrationReceipt) {
    const verified = await verify(client, proof, previewFile);
    return { ...verified, outcome: 'already_applied' };
  }
  unchanged(await snapshot(client, [proof.source, proof.destination]), proof, p);
  await hooks.afterPreflight?.();
  const session = client.startSession(),
    receipt = receiptFor(proof, p, previewFile),
    deadline = Date.now() + TRANSACTION_TIMEOUT_MS;
  try {
    session.startTransaction({
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority', wtimeoutMS: 10000 },
      maxCommitTimeMS: 10000,
    });
    await assertReadable(client, proof, session);
    const baseline = await snapshot(client, [proof.source, proof.destination], session);
    unchanged(baseline, proof, p);
    const checked = inspect(baseline, proof.source, proof.destination, p.selected);
    requireThat(checked.errors.length === 0, 'PREREQUISITE_CHANGED');
    const result = await client
      .db(proof.destination)
      .collection('_application_control')
      .replaceOne(
        {
          _id: plain(Buffer.from(p.previousControlHex, 'hex'))._id,
          workspaceId: new BSON.ObjectId(p.selected.workspaceId),
          revision: p.destinationRevision,
          migrationReceipt: { $exists: false },
        },
        controlFor(p, receipt),
        { session },
      );
    requireThat(result.matchedCount === 1, 'DESTINATION_REVISION_CHANGED');
    await hooks.afterControl?.();
    for (const c of RESEARCH) {
      requireThat(Date.now() < deadline, 'TRANSACTION_DEADLINE');
      const docs = baseline.data[proof.source][c].map((b) => transform(b, c, p.selected));
      if (docs.length)
        await client
          .db(proof.destination)
          .collection(c)
          .insertMany(docs, { session, ordered: true });
      await hooks.afterCollection?.(c);
    }
    await verify(client, proof, previewFile, { session, strictUnrelated: true });
    await hooks.beforeCommit?.();
    await assertMutationScope(client, proof, confirmation, 'execute');
    // Fresh independent snapshot: transaction isolation is NOT a source writer barrier.
    unchanged(await snapshot(client, [proof.source, proof.destination]), proof, p);
    requireThat(Date.now() < deadline, 'TRANSACTION_DEADLINE');
    try {
      await session.commitTransaction();
      await hooks.afterCommit?.();
    } catch (error) {
      if (
        error.hasErrorLabel?.('UnknownTransactionCommitResult') ||
        error.code === 'SIMULATED_AMBIGUOUS_COMMIT'
      ) {
        try {
          const verified = await verify(client, proof, previewFile, { strictUnrelated: true });
          return { ...verified, outcome: 'committed_after_ambiguous_acknowledgement' };
        } catch {
          require('./common.cjs').fail('AMBIGUOUS_COMMIT_REQUIRES_STATUS');
        }
      }
      throw error;
    }
  } catch (error) {
    if (session.inTransaction() && error.code !== 'AMBIGUOUS_COMMIT_REQUIRES_STATUS')
      await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
  return {
    ...(await verify(client, proof, previewFile, { strictUnrelated: true })),
    outcome: 'committed',
  };
}
async function rollback(client, proof, previewFile, confirmation, hooks = {}) {
  await assertMutationScope(client, proof, confirmation, 'rollback');
  const p = validatePreview(proof, previewFile, true);
  checkConfirmation(proof, previewFile, confirmation, 'rollback');
  const session = client.startSession();
  try {
    session.startTransaction({
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority', wtimeoutMS: 10000 },
      maxCommitTimeMS: 10000,
    });
    const verified = await verify(client, proof, previewFile, { session });
    if (isPersistent(proof))
      requireThat(
        confirmation.payload.authorization.rollbackReceiptSignature ===
          verified.receipt.signature &&
          new Date(confirmation.payload.authorization.approvedAt) >= verified.receipt.committedAt,
        'SEPARATE_ROLLBACK_AUTHORIZATION_REQUIRED',
      );
    const receipt = sealReceipt(proof, {
      ...verified.receipt,
      outcome: 'rolled_back',
      rolledBackAt: new Date(),
      rollbackId: randomUUID(),
    });
    const updated = await client
      .db(proof.destination)
      .collection('_application_control')
      .replaceOne(
        {
          workspaceId: new BSON.ObjectId(p.selected.workspaceId),
          revision: p.destinationRevision + 1,
          'migrationReceipt.runId': p.runId,
          'migrationReceipt.outcome': 'committed',
        },
        controlFor(p, receipt),
        { session },
      );
    requireThat(updated.matchedCount === 1, 'LATER_WORKSPACE_ACTIVITY');
    const source = await snapshot(client, [proof.source], session);
    for (const c of RESEARCH) {
      const ids = source.data[proof.source][c].map((b) => plain(b)._id);
      const deleted = await client
        .db(proof.destination)
        .collection(c)
        .deleteMany(
          { _id: { $in: ids }, workspaceId: new BSON.ObjectId(p.selected.workspaceId) },
          { session },
        );
      requireThat(deleted.deletedCount === ids.length, 'ROLLBACK_RECORD_MISMATCH');
    }
    await hooks.beforeCommit?.();
    await assertMutationScope(client, proof, confirmation, 'rollback');
    await verify(client, proof, previewFile);
    try {
      await session.commitTransaction();
      await hooks.afterCommit?.();
    } catch (error) {
      if (
        error.hasErrorLabel?.('UnknownTransactionCommitResult') ||
        error.code === 'SIMULATED_AMBIGUOUS_COMMIT'
      ) {
        try {
          const resolved = await status(client, proof, previewFile);
          requireThat(resolved.outcome === 'rolled_back', 'AMBIGUOUS_ROLLBACK_REQUIRES_STATUS');
          return { ...resolved, outcome: 'rolled_back_after_ambiguous_acknowledgement' };
        } catch {
          require('./common.cjs').fail('AMBIGUOUS_ROLLBACK_REQUIRES_STATUS');
        }
      }
      throw error;
    }
    return {
      outcome: 'rolled_back',
      revision: p.destinationRevision + 2,
      sourceUnchanged: true,
      authenticationUntouched: true,
    };
  } catch (error) {
    if (session.inTransaction() && error.code !== 'AMBIGUOUS_ROLLBACK_REQUIRES_STATUS')
      await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
}
async function status(client, proof, previewFile) {
  await assertReadable(client, proof);
  const p = validatePreview(proof, previewFile, true),
    bundle = await snapshot(client, [proof.source, proof.destination]);
  const controls = bundle.data[proof.destination]._application_control ?? [],
    raw = controls.find((b) => String(plain(b).workspaceId) === p.selected.workspaceId),
    control = raw ? plain(raw) : null,
    receipt = control?.migrationReceipt;
  if (!receipt) {
    unchanged(bundle, proof, p);
    return { outcome: 'not_applied', verified: true };
  }
  requireThat(validReceipt(proof, receipt), 'MIGRATION_RECEIPT_MISMATCH');
  requireThat(
    receipt.runId === p.runId &&
      receipt.previewDigest === previewFile.digest &&
      receipt.sourceFingerprint === p.sourceFingerprint &&
      receipt.destinationBaseline === p.destinationFingerprint &&
      String(receipt.workspaceId) === p.selected.workspaceId &&
      String(receipt.userId) === p.selected.userId,
    'MIGRATION_RECEIPT_MISMATCH',
  );
  if (receipt.outcome === 'committed') return verify(client, proof, previewFile);
  requireThat(
    receipt.outcome === 'rolled_back' &&
      receipt.rolledBackAt instanceof Date &&
      typeof receipt.rollbackId === 'string',
    'MIGRATION_RECEIPT_MISMATCH',
  );
  requireThat(
    hash(raw) === hash(BSON.serialize(controlFor(p, receipt))),
    'LATER_WORKSPACE_ACTIVITY',
  );
  for (const c of RESEARCH)
    requireThat(
      !bundle.data[proof.destination][c].some(
        (b) => String(plain(b).workspaceId) === p.selected.workspaceId,
      ),
      'LATER_WORKSPACE_ACTIVITY',
    );
  requireThat(datasetDigest(bundle, proof.source) === p.sourceFingerprint, 'SOURCE_CHANGED');
  return { outcome: 'rolled_back', verified: true, revision: control.revision };
}
module.exports = {
  preview,
  confirm,
  confirmReal,
  execute,
  verify,
  rollback,
  status,
  validatePreview,
  PREVIEW_LIFETIME_MS,
  TRANSACTION_TIMEOUT_MS,
};

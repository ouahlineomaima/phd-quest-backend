const { randomUUID, randomBytes } = require('node:crypto');
const {
  BSON,
  requireThat,
  hash,
  signature,
  equalSignature,
  canonical,
  decode,
} = require('./common.cjs');
const { snapshot, datasetDigest } = require('./snapshot.cjs');
const files = require('./private-files.cjs');
const { atStage, cleanup } = require('./atlas-diagnostics.cjs');
const {
  AUTH_INDEXES,
  TRANSFER,
  TRANSIENT,
  settings,
  transferRows,
  validateGraph,
  assertNoCollisions,
  uuid,
} = require('./atlas-policy.cjs');
const LIFETIME = 30 * 60 * 1000;
const markerName = (role) => (role === 'source' ? '_auth_development' : '_auth_production');
const signed = (proof, payload) => ({
  payload,
  digest: hash(payload),
  signature: signature(proof.secret, payload),
});
function verify(proof, envelope, kind, fresh = true) {
  requireThat(
    envelope?.payload?.kind === kind &&
      envelope.payload.runId === proof.runId &&
      envelope.digest === hash(envelope.payload) &&
      equalSignature(envelope.signature, signature(proof.secret, envelope.payload)),
    'SIGNED_DOCUMENT_INVALID',
  );
  if (fresh) {
    const age = Date.now() - new Date(envelope.payload.createdAt).getTime();
    requireThat(Number.isFinite(age) && age >= -5000 && age <= LIFETIME, 'APPROVAL_EXPIRED');
  }
  return envelope.payload;
}
function assertProof(config, proof) {
  requireThat(
    proof?.version === 1 &&
      proof.binding === settings(config).binding &&
      /^[a-f0-9]{64}$/.test(proof.secret),
    'TRANSFER_PROOF_INVALID',
  );
}
async function identity(client, config, role, session) {
  const cfg = settings(config),
    name = role === 'source' ? cfg.sourceName : cfg.targetName;
  const topology = await client.db(name).admin().command({ hello: 1 });
  requireThat(
    topology.setName &&
      topology.isWritablePrimary === true &&
      Number.isFinite(topology.logicalSessionTimeoutMinutes),
    'REPLICA_SET_REQUIRED',
  );
  const entries = await client.db(name).listCollections().toArray();
  const allowed = [...TRANSFER, ...TRANSIENT, markerName(role)];
  requireThat(
    entries.every((row) => allowed.includes(row.name)) &&
      entries.some((row) => row.name === markerName(role)),
    'DATABASE_CONTENT_BOUNDARY_REFUSED',
  );
  const entry = entries.find((row) => row.name === markerName(role));
  const marker = await client
    .db(name)
    .collection(markerName(role))
    .findOne({ _id: role === 'source' ? 'auth-dev' : 'auth-production' }, { session });
  requireThat(
    marker?.application === 'phd-quest-auth' &&
      marker.version === 1 &&
      (role === 'source' || marker.databaseId === config.targetDatabaseId),
    'DATABASE_MARKER_MISMATCH',
  );
  if (config.mode === 'synthetic')
    requireThat(
      marker.testOwner === cfg.sourceName.replace(/_source$/, ''),
      'SYNTHETIC_OWNERSHIP_REQUIRED',
    );
  requireThat(/^[a-f0-9]{32}$/.test(uuid(entry.info?.uuid)), 'MARKER_UUID_REQUIRED');
  return {
    binding: cfg.binding,
    name,
    replicaSet: topology.setName,
    markerUuid: uuid(entry.info.uuid),
    markerDigest: hash(marker),
  };
}
async function inspect(sourceClient, targetClient, config) {
  return {
    version: 1,
    source: await identity(sourceClient, config, 'source'),
    target: await identity(targetClient, config, 'target'),
    binding: settings(config).binding,
  };
}
async function assertPins(sourceClient, targetClient, config, pins, targetSession) {
  requireThat(
    canonical(await identity(sourceClient, config, 'source')) === canonical(pins.source) &&
      canonical(await identity(targetClient, config, 'target', targetSession)) ===
        canonical(pins.target),
    'DATABASE_IDENTITY_CHANGED',
  );
}
function createProof(config, pins) {
  requireThat(
    pins?.version === 1 && pins.binding === settings(config).binding,
    'EXPLICIT_IDENTITY_PINS_REQUIRED',
  );
  return {
    version: 1,
    runId: randomUUID(),
    secret: randomBytes(32).toString('hex'),
    binding: pins.binding,
    pins,
  };
}
async function capture(client, name, session) {
  const bundle = await snapshot(client, [name], session);
  // TTL expiry does not invalidate durable fingerprints. Transients are never exported.
  bundle.catalogs[name] = bundle.catalogs[name].filter((row) => !TRANSIENT.includes(row.name));
  for (const c of TRANSIENT) {
    delete bundle.data[name][c];
    delete bundle.fingerprints[name][c];
  }
  return {
    name,
    rows: Object.fromEntries(
      Object.entries(bundle.data[name]).map(([c, rows]) => [
        c,
        rows.map((row) => row.toString('hex')),
      ]),
    ),
    catalogs: bundle.catalogs[name],
    fingerprint: datasetDigest(bundle, name),
  };
}
function assertIndexes(source, target) {
  const { checkIndexes } = require('./inspection.cjs');
  for (const bundle of [source, target]) {
    checkIndexes({ catalogs: { [bundle.name]: bundle.catalogs } }, bundle.name);
    for (const expected of AUTH_INDEXES) {
      const index = bundle.catalogs
        .find((c) => c.name === expected.collection)
        ?.indexes.find((i) => i.name === expected.options.name);
      requireThat(
        index &&
          index.unique === true &&
          canonical(Object.entries(index.key).map(([k, v]) => [k, Number(v)])) ===
            canonical(Object.entries(expected.key)) &&
          canonical(index.partialFilterExpression ?? null) ===
            canonical(expected.options.partialFilterExpression ?? null),
        'AUTH_INDEX_CONTRACT_MISMATCH',
      );
    }
  }
  // Every destination collection and index must already exist. No DDL on Atlas.
  for (const name of TRANSFER) {
    const from = source.catalogs.find((row) => row.name === name),
      to = target.catalogs.find((row) => row.name === name);
    requireThat(
      from && to && canonical(from.options) === canonical(to.options),
      'DESTINATION_SCHEMA_MISMATCH',
    );
    const normalize = (index) => {
      const { v, ns, ...rest } = index;
      return { ...rest, key: Object.entries(index.key) };
    };
    requireThat(
      canonical(from.indexes.map(normalize).sort((a, b) => a.name.localeCompare(b.name))) ===
        canonical(to.indexes.map(normalize).sort((a, b) => a.name.localeCompare(b.name))),
      'DESTINATION_INDEX_MISMATCH',
    );
  }
}
async function preview(sourceClient, targetClient, config, proof) {
  assertProof(config, proof);
  await assertPins(sourceClient, targetClient, config, proof.pins);
  const cfg = settings(config),
    source = await capture(sourceClient, cfg.sourceName),
    target = await capture(targetClient, cfg.targetName);
  assertIndexes(source, target);
  const from = transferRows(source),
    to = transferRows(target);
  const warnings = validateGraph(from);
  validateGraph(to);
  assertNoCollisions(from, to);
  const counts = Object.fromEntries(TRANSFER.map((c) => [c, from[c].length]));
  const bytes = TRANSFER.reduce(
    (n, c) => n + source.rows[c].reduce((s, hex) => s + hex.length / 2, 0),
    0,
  );
  requireThat(
    Object.values(counts).reduce((n, c) => n + c, 0) > 0 &&
      Object.values(counts).reduce((n, c) => n + c, 0) <= 10000 &&
      bytes <= 8 * 1024 * 1024,
    'TRANSFER_SIZE_LIMIT',
  );
  return signed(proof, {
    kind: 'atlas-preview-v1',
    runId: proof.runId,
    createdAt: new Date(),
    binding: proof.binding,
    pins: proof.pins,
    sourceFingerprint: source.fingerprint,
    targetFingerprint: target.fingerprint,
    counts,
    bytes,
    warnings,
  });
}
function approve(proof, previewFile, decision, operation = 'transfer', receipt) {
  const p = verify(proof, previewFile, 'atlas-preview-v1', operation === 'transfer');
  requireThat(
    ['transfer', 'compensate'].includes(operation) &&
      decision?.approved === true &&
      decision.operation === operation &&
      decision.previewDigest === previewFile.digest &&
      decision.writersStopped === true &&
      decision.directWritersClosed === true &&
      decision.localRecoveryExceptionAccepted === true,
    'EXPLICIT_OPERATOR_APPROVAL_REQUIRED',
  );
  const age = Date.now() - new Date(decision.approvedAt).getTime();
  requireThat(Number.isFinite(age) && age >= -5000 && age <= LIFETIME, 'APPROVAL_EXPIRED');
  requireThat(p.binding === proof.binding, 'PREVIEW_BINDING_CHANGED');
  if (operation === 'compensate') verify(proof, receipt, 'atlas-transfer-receipt-v1', false);
  return signed(proof, {
    kind: 'atlas-approval-v1',
    runId: proof.runId,
    createdAt: new Date(),
    operation,
    previewDigest: previewFile.digest,
    receiptDigest: receipt?.digest ?? null,
    decisionDigest: hash(decision),
  });
}
function validateApproval(proof, previewFile, approval, operation, receipt) {
  const p = verify(proof, previewFile, 'atlas-preview-v1', operation === 'transfer');
  const a = verify(proof, approval, 'atlas-approval-v1');
  requireThat(
    p.binding === proof.binding &&
      a.operation === operation &&
      a.previewDigest === previewFile.digest &&
      a.receiptDigest === (receipt?.digest ?? null),
    'APPROVAL_BINDING_CHANGED',
  );
  return p;
}
function insertedDocuments(source, name) {
  return source.rows[name].map((hex) => {
    const row = decode(Buffer.from(hex, 'hex'));
    return name !== '_application_control'
      ? row
      : Object.fromEntries(
          ['_id', 'workspaceId', 'revision', 'journeyInitialization']
            .filter((key) => Object.hasOwn(row, key))
            .map((key) => [key, row[key]]),
        );
  });
}
function expectedTarget(source, target) {
  const rows = { ...target.rows };
  for (const c of TRANSFER)
    rows[c] = [
      ...target.rows[c],
      ...insertedDocuments(source, c).map((r) => BSON.serialize(r).toString('hex')),
    ];
  return rows;
}
function sameRows(actual, expected) {
  const normalize = (rows) =>
    Object.fromEntries(
      Object.entries(rows)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([c, values]) => [c, [...values].sort()]),
    );
  return hash(normalize(actual)) === hash(normalize(expected));
}
async function transfer(
  sourceClient,
  targetClient,
  config,
  proof,
  previewFile,
  approval,
  recovery,
  journalFile,
) {
  assertProof(config, proof);
  const p = validateApproval(proof, previewFile, approval, 'transfer');
  const r = verify(proof, recovery, 'atlas-recovery-v1');
  requireThat(
    r.previewDigest === previewFile.digest &&
      r.sourceFingerprint === p.sourceFingerprint &&
      r.targetFingerprint === p.targetFingerprint &&
      r.restoreVerified === true,
    'VERIFIED_RECOVERY_REQUIRED',
  );
  await atStage('verify-recovery-files', () =>
    require('./atlas-recovery.cjs').verifyRecoveryFiles(proof, recovery),
  );
  // Consume authorization before any write. Unknown commit results are reconciled,
  // never automatically retried. The prepared receipt survives process failure.
  files.write(
    journalFile,
    signed(proof, {
      kind: 'atlas-attempt-v1',
      runId: proof.runId,
      createdAt: new Date(),
      approvalDigest: approval.digest,
    }),
  );
  await atStage('verify-transfer-pins', () =>
    assertPins(sourceClient, targetClient, config, proof.pins),
  );
  const cfg = settings(config),
    source = await atStage('capture-source-before-transfer', () =>
      capture(sourceClient, cfg.sourceName),
    );
  requireThat(source.fingerprint === p.sourceFingerprint, 'SOURCE_CHANGED');
  const session = targetClient.startSession();
  let primaryError;
  try {
    session.startTransaction({
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      maxCommitTimeMS: 10000,
    });
    await atStage('verify-transaction-pins', () =>
      assertPins(sourceClient, targetClient, config, proof.pins, session),
    );
    const target = await atStage('capture-target-before-insert', () =>
      capture(targetClient, cfg.targetName, session),
    );
    requireThat(target.fingerprint === p.targetFingerprint, 'TARGET_CHANGED');
    assertIndexes(source, target);
    validateGraph(transferRows(source));
    assertNoCollisions(transferRows(source), transferRows(target));
    for (const name of TRANSFER) {
      const docs = insertedDocuments(source, name);
      if (docs.length)
        await atStage(`insert:${name}`, () =>
          targetClient
            .db(cfg.targetName)
            .collection(name)
            .insertMany(docs, { session, ordered: true }),
        );
    }
    const post = await atStage('capture-target-after-insert', () =>
      capture(targetClient, cfg.targetName, session),
    );
    requireThat(sameRows(post.rows, expectedTarget(source, target)), 'TRANSFER_BSON_MISMATCH');
    requireThat(
      (await atStage('verify-source-before-commit', () => capture(sourceClient, cfg.sourceName)))
        .fingerprint === p.sourceFingerprint,
      'SOURCE_CHANGED',
    );
    const receipt = signed(proof, {
      kind: 'atlas-transfer-receipt-v1',
      runId: proof.runId,
      createdAt: new Date(),
      previewDigest: previewFile.digest,
      postFingerprint: post.fingerprint,
      beforeFingerprint: target.fingerprint,
      importedUserIds: transferRows(source).auth_users.map((u) => String(u._id)),
      importedIds: Object.fromEntries(
        TRANSFER.map((c) => [c, transferRows(source)[c].map((row) => String(row._id))]),
      ),
    });
    await atStage('write-prepared-receipt', () => files.write(journalFile + '.receipt', receipt));
    await atStage('commit-transfer', () => session.commitTransaction());
    return receipt;
  } catch (error) {
    primaryError = error;
    if (session.inTransaction())
      await cleanup(error, [['abort-transfer-transaction', () => session.abortTransaction()]]);
    throw error;
  } finally {
    await cleanup(primaryError, [['end-transfer-session', () => session.endSession()]]);
  }
}
async function verifyTransfer(sourceClient, targetClient, config, proof, receipt) {
  assertProof(config, proof);
  const r = verify(proof, receipt, 'atlas-transfer-receipt-v1', false);
  await assertPins(sourceClient, targetClient, config, proof.pins);
  return {
    exactPostState:
      (await capture(targetClient, settings(config).targetName)).fingerprint === r.postFingerprint,
  };
}
async function compensate(
  sourceClient,
  targetClient,
  config,
  proof,
  previewFile,
  receipt,
  approval,
) {
  assertProof(config, proof);
  validateApproval(proof, previewFile, approval, 'compensate', receipt);
  const r = verify(proof, receipt, 'atlas-transfer-receipt-v1', false);
  requireThat(r.previewDigest === previewFile.digest, 'RECEIPT_BINDING_CHANGED');
  await assertPins(sourceClient, targetClient, config, proof.pins);
  const cfg = settings(config),
    session = targetClient.startSession();
  try {
    session.startTransaction({
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      maxCommitTimeMS: 10000,
    });
    await assertPins(sourceClient, targetClient, config, proof.pins, session);
    requireThat(
      (await capture(targetClient, cfg.targetName, session)).fingerprint === r.postFingerprint,
      'COMPENSATION_STATE_CHANGED',
    );
    for (const name of ['auth_sessions', 'auth_tokens'])
      requireThat(
        (await targetClient
          .db(cfg.targetName)
          .collection(name)
          .countDocuments(
            { userId: { $in: r.importedUserIds.map((u) => new BSON.ObjectId(u)) } },
            { session },
          )) === 0,
        'COMPENSATION_AUTH_ACTIVITY',
      );
    for (const name of [...TRANSFER].reverse()) {
      const ids = r.importedIds[name].map((value) => new BSON.ObjectId(value));
      if (ids.length)
        requireThat(
          (
            await targetClient
              .db(cfg.targetName)
              .collection(name)
              .deleteMany({ _id: { $in: ids } }, { session })
          ).deletedCount === ids.length,
          'COMPENSATION_COUNT_CHANGED',
        );
    }
    requireThat(
      (await capture(targetClient, cfg.targetName, session)).fingerprint === r.beforeFingerprint,
      'COMPENSATION_BSON_MISMATCH',
    );
    await session.commitTransaction();
    return { compensated: true, originalTargetRestored: true };
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction().catch(() => {});
    throw error;
  } finally {
    await session.endSession();
  }
}
module.exports = {
  markerName,
  signed,
  verify,
  assertProof,
  identity,
  inspect,
  assertPins,
  createProof,
  capture,
  preview,
  approve,
  transfer,
  verifyTransfer,
  compensate,
  sameRows,
  settings,
  TRANSFER,
};

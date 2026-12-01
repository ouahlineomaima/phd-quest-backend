const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { BSON, hash, signature } = require('../../scripts/research-migration/common.cjs');
const { validateNames, cleanupPair } = require('../../scripts/research-migration/safety.cjs');
const { restoreBackups } = require('../../scripts/research-migration/recovery.cjs');
const {
  validateRealNames,
  validateApproval,
  validateRecoveryEvidence,
  assertMutationScope,
} = require('../../scripts/research-migration/real-execution.cjs');
const engine = require('../../scripts/research-migration/engine.cjs');
function fixture() {
  const proof = {
    version: 1,
    purpose: 'persistent-read-only',
    runId: randomUUID(),
    secret: randomBytes(32).toString('hex'),
    source: 'phd_quest',
    destination: 'phd_quest_auth_dev',
    cluster: 'synthetic-replica-identity',
    identities: {
      source: 'synthetic-control-source',
      destination: 'synthetic-control-destination',
    },
  };
  const selected = Object.fromEntries(
    ['userId', 'workspaceId', 'membershipId', 'googleIdentityId', 'passwordIdentityId'].map((k) => [
      k,
      new BSON.ObjectId().toHexString(),
    ]),
  );
  const payload = {
    mappingVersion: 1,
    executionPolicy: 'read-only',
    runId: proof.runId,
    source: proof.source,
    destination: proof.destination,
    cluster: proof.cluster,
    identities: proof.identities,
    selected,
    createdAt: new Date(Date.now() - 1000),
    sourceFingerprint: 'a'.repeat(64),
    destinationFingerprint: 'b'.repeat(64),
    report: { errors: [] },
  };
  const preview = { payload, digest: hash(payload), signature: signature(proof.secret, payload) };
  const approval = {
    stage: 'stage-f-mission-3',
    purpose: 'AUTHORIZE REAL MIGRATION',
    approved: true,
    approvedAt: new Date(),
    previewDigest: preview.digest,
    selected,
    sourceFingerprint: payload.sourceFingerprint,
    destinationFingerprint: payload.destinationFingerprint,
    exclusiveWritersConfirmed: true,
    applicationBackendsSuspended: true,
    legacyRestartPrevented: true,
    encryptedOffHostCopyVerified: true,
    requiredConfigurationAndKeysAccessible: true,
    backupDirectory: 'synthetic-backup',
    restoreVerificationFile: 'synthetic-restore',
    offHostEncryptedCopyPath: 'synthetic-encrypted-offhost',
    backupChecksumManifestSHA256: '1'.repeat(64),
    restoreVerificationSHA256: '2'.repeat(64),
    offHostEncryptedCopySHA256: '3'.repeat(64),
    offHostVerification: 'cloud-upload-confirmed',
  };
  return { proof, preview, approval };
}
const code = (fn, expected) => assert.throws(fn, (e) => e.code === expected);
test('real gate accepts only the exact existing namespace pair with an explicit fresh bound approval', () => {
  const f = fixture();
  validateRealNames(f.proof);
  assert.equal(validateApproval(f.proof, f.preview, f.approval, 'execute'), f.approval);
  const confirmed = engine.confirmReal(f.proof, f.preview, f.approval);
  assert.equal(confirmed.payload.purpose, 'AUTHORIZE REAL MIGRATION');
  assert.equal(confirmed.signature, signature(f.proof.secret, confirmed.payload));
});
test('preparation and ordinary rehearsal confirmation cannot authorize a real write', async () => {
  const f = fixture();
  code(
    () => engine.confirmReal(f.proof, f.preview, { ...f.approval, approved: false }),
    'REAL_AUTHORIZATION_REQUIRED',
  );
  code(
    () => engine.confirm(f.proof, f.preview, f.approval.selected, f.preview.digest),
    'PERSISTENT_EXECUTION_DISABLED',
  );
  let touched = false;
  await assert.rejects(
    () =>
      assertMutationScope(
        {
          db() {
            touched = true;
          },
        },
        f.proof,
        {},
        'execute',
      ),
    (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
  );
  assert.equal(touched, false);
});
function localApproval(f) {
  const a = {
    ...f.approval,
    recoveryStoragePolicy: 'local-only-explicit-user-waiver',
    encryptedOffHostCopyVerified: false,
    offHostVerification: 'not-performed-user-waived',
    encryptedLocalCopyVerified: true,
    localEncryptedRecoveryCopyPath: 'synthetic-local-archive',
    localEncryptedRecoveryCopySHA256: '3'.repeat(64),
    localOnlyRecoveryWaiver: {
      accepted: true,
      sameHostLossRiskAccepted: true,
      preserveRecoveryFolderUnchanged: true,
      authority: 'explicit-user-instruction',
      userInstruction: 'Proceed with local-only recovery and leave the recovery folder unchanged.',
    },
  };
  delete a.offHostEncryptedCopyPath;
  delete a.offHostEncryptedCopySHA256;
  return a;
}
test('explicit informed local-only waiver is signed without claiming off-host verification', () => {
  const f = fixture(),
    a = localApproval(f);
  validateApproval(f.proof, f.preview, a, 'execute');
  const c = engine.confirmReal(f.proof, f.preview, a);
  assert.equal(c.payload.authorization.encryptedOffHostCopyVerified, false);
  assert.equal(c.payload.authorization.localOnlyRecoveryWaiver.accepted, true);
});
test('local-only policy refuses absent waiver, unaccepted same-host risk and false off-host claims', () => {
  const f = fixture(),
    a = localApproval(f);
  for (const waiver of [
    undefined,
    { ...a.localOnlyRecoveryWaiver, accepted: false },
    { ...a.localOnlyRecoveryWaiver, sameHostLossRiskAccepted: false },
  ])
    code(
      () =>
        validateApproval(f.proof, f.preview, { ...a, localOnlyRecoveryWaiver: waiver }, 'execute'),
      'EXPLICIT_LOCAL_RECOVERY_WAIVER_REQUIRED',
    );
  code(
    () =>
      validateApproval(f.proof, f.preview, { ...a, encryptedOffHostCopyVerified: true }, 'execute'),
    'LOCAL_ONLY_RECOVERY_MUST_NOT_CLAIM_OFFHOST',
  );
});
test('real gate refuses changed immutable user/workspace binding and dataset fingerprints', () => {
  const f = fixture();
  for (const changed of [
    { selected: { ...f.approval.selected, workspaceId: new BSON.ObjectId().toHexString() } },
    { sourceFingerprint: '0'.repeat(64) },
    { destinationFingerprint: '0'.repeat(64) },
    { previewDigest: '0'.repeat(64) },
  ])
    code(
      () => validateApproval(f.proof, f.preview, { ...f.approval, ...changed }, 'execute'),
      'REAL_AUTHORIZATION_BINDING_CHANGED',
    );
});
test('real gate refuses changed names, namespace mixing and expired or future approval', () => {
  const f = fixture();
  code(
    () =>
      validateRealNames({
        ...f.proof,
        destination: 'phd_quest_auth_test_' + randomBytes(16).toString('hex'),
      }),
    'PERSISTENT_EXECUTION_DISABLED',
  );
  code(
    () => validateRealNames({ ...f.proof, source: 'phd_quest_other' }),
    'PERSISTENT_EXECUTION_DISABLED',
  );
  for (const approvedAt of [new Date(Date.now() - 3600000), new Date(Date.now() + 60000)])
    code(
      () => validateApproval(f.proof, f.preview, { ...f.approval, approvedAt }, 'execute'),
      'REAL_AUTHORIZATION_EXPIRED',
    );
});
test('real gate requires suspended/exclusive writers, encrypted off-host verification and separate key access', () => {
  const f = fixture();
  for (const field of [
    'exclusiveWritersConfirmed',
    'applicationBackendsSuspended',
    'legacyRestartPrevented',
    'encryptedOffHostCopyVerified',
    'requiredConfigurationAndKeysAccessible',
  ])
    code(
      () => validateApproval(f.proof, f.preview, { ...f.approval, [field]: false }, 'execute'),
      'REAL_RECOVERY_PREREQUISITE_MISSING',
    );
  code(
    () =>
      validateApproval(
        f.proof,
        f.preview,
        { ...f.approval, offHostVerification: 'local-folder' },
        'execute',
      ),
    'REAL_OFFHOST_CONFIRMATION_REQUIRED',
  );
});
test('real recovery evidence rejects changed archives/manifests and unverified restore', () => {
  const f = fixture(),
    db = {
      rawBsonFingerprintsIdentical: true,
      bsonTypesAndDocumentIdentifiersPreserved: true,
      collectionOptionsAndIndexDefinitionsPreserved: true,
      majorityCommitVerified: true,
    };
  const evidence = {
    backupHash: f.approval.backupChecksumManifestSHA256,
    restoreHash: f.approval.restoreVerificationSHA256,
    offHostHash: f.approval.offHostEncryptedCopySHA256,
    restoreReport: {
      cleanupOwnedTemporaryDatabases: true,
      temporaryDatabasesRemaining: 0,
      databases: [db, db],
    },
  };
  validateRecoveryEvidence(f.approval, evidence);
  code(
    () => validateRecoveryEvidence(f.approval, { ...evidence, offHostHash: '0'.repeat(64) }),
    'REAL_RECOVERY_CHECKSUM_CHANGED',
  );
  code(
    () =>
      validateRecoveryEvidence(f.approval, {
        ...evidence,
        restoreReport: { ...evidence.restoreReport, temporaryDatabasesRemaining: 1 },
      }),
    'REAL_RESTORE_VERIFICATION_REQUIRED',
  );
});
test('tampered signed real confirmation refuses before any database access', async () => {
  const f = fixture(),
    confirmation = engine.confirmReal(f.proof, f.preview, f.approval);
  confirmation.payload.authorization.backupChecksumManifestSHA256 = '0'.repeat(64);
  let touched = false;
  await assert.rejects(
    () =>
      assertMutationScope(
        {
          db() {
            touched = true;
          },
        },
        f.proof,
        confirmation,
        'execute',
      ),
    (e) => e.code === 'REAL_AUTHORIZATION_INVALID',
  );
  assert.equal(touched, false);
});
test('migration authorization never permits rollback; rollback needs a separate receipt-bound decision', async () => {
  const f = fixture(),
    confirmation = engine.confirmReal(f.proof, f.preview, f.approval);
  await assert.rejects(
    () => assertMutationScope({}, f.proof, confirmation, 'rollback'),
    (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
  );
  const rollback = { ...f.approval, purpose: 'AUTHORIZE REAL ROLLBACK' };
  code(
    () => engine.confirmReal(f.proof, f.preview, rollback, 'rollback'),
    'SEPARATE_ROLLBACK_AUTHORIZATION_REQUIRED',
  );
  const approved = engine.confirmReal(
    f.proof,
    f.preview,
    { ...rollback, rollbackReceiptSignature: '4'.repeat(64) },
    'rollback',
  );
  assert.equal(approved.payload.purpose, 'AUTHORIZE REAL ROLLBACK');
});
test('restore and cleanup remain permanently blocked for persistent namespaces even after real authorization', async () => {
  const f = fixture();
  code(() => validateNames(f.proof.source, f.proof.destination), 'PERSISTENT_EXECUTION_DISABLED');
  let touched = false;
  const client = {
    db() {
      touched = true;
    },
  };
  await assert.rejects(
    () => cleanupPair(client, f.proof),
    (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
  );
  await assert.rejects(
    () => restoreBackups(client, f.proof, 'not-read'),
    (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
  );
  assert.equal(touched, false);
});

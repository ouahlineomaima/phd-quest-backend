const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const {
  requireThat,
  canonical,
  hash,
  signature,
  equalSignature,
  VERSION,
} = require('./common.cjs');
const { assertOwned, assertReadable } = require('./safety.cjs');
const { verifyBackupFiles } = require('./recovery.cjs');
const files = require('./private-files.cjs');
const PURPOSES = { execute: 'AUTHORIZE REAL MIGRATION', rollback: 'AUTHORIZE REAL ROLLBACK' };
function localOnlyRecovery(approval) {
  return approval.recoveryStoragePolicy === 'local-only-explicit-user-waiver';
}
function recoveryCopyPath(approval) {
  return localOnlyRecovery(approval)
    ? approval.localEncryptedRecoveryCopyPath
    : approval.offHostEncryptedCopyPath;
}
function recoveryCopyHash(approval) {
  return localOnlyRecovery(approval)
    ? approval.localEncryptedRecoveryCopySHA256
    : approval.offHostEncryptedCopySHA256;
}

function isPersistent(proof) {
  return proof?.purpose === 'persistent-read-only';
}
function validateRealNames(proof) {
  requireThat(
    isPersistent(proof) &&
      proof.version === VERSION &&
      proof.source === 'phd_quest' &&
      proof.destination === 'phd_quest_auth_dev',
    'PERSISTENT_EXECUTION_DISABLED',
  );
}
function validateApproval(proof, preview, approval, operation, now = Date.now()) {
  validateRealNames(proof);
  requireThat(
    approval?.approved === true &&
      approval.purpose === PURPOSES[operation] &&
      approval.stage === 'stage-f-mission-3',
    'REAL_AUTHORIZATION_REQUIRED',
  );
  requireThat(
    approval.previewDigest === preview.digest &&
      canonical(approval.selected) === canonical(preview.payload.selected) &&
      approval.sourceFingerprint === preview.payload.sourceFingerprint &&
      approval.destinationFingerprint === preview.payload.destinationFingerprint,
    'REAL_AUTHORIZATION_BINDING_CHANGED',
  );
  const at = new Date(approval.approvedAt).getTime(),
    created = new Date(preview.payload.createdAt).getTime();
  requireThat(
    Number.isFinite(at) && at >= created && at <= now + 5000 && now - at <= 30 * 60 * 1000,
    'REAL_AUTHORIZATION_EXPIRED',
  );
  for (const field of [
    'exclusiveWritersConfirmed',
    'applicationBackendsSuspended',
    'legacyRestartPrevented',
    'requiredConfigurationAndKeysAccessible',
  ])
    requireThat(approval[field] === true, 'REAL_RECOVERY_PREREQUISITE_MISSING');
  for (const field of ['backupChecksumManifestSHA256', 'restoreVerificationSHA256'])
    requireThat(
      typeof approval[field] === 'string' && /^[a-f0-9]{64}$/.test(approval[field]),
      'REAL_RECOVERY_EVIDENCE_REQUIRED',
    );
  requireThat(
    typeof recoveryCopyHash(approval) === 'string' &&
      /^[a-f0-9]{64}$/.test(recoveryCopyHash(approval)),
    'REAL_RECOVERY_EVIDENCE_REQUIRED',
  );
  for (const field of ['backupDirectory', 'restoreVerificationFile'])
    requireThat(
      typeof approval[field] === 'string' && approval[field].length > 0,
      'REAL_RECOVERY_EVIDENCE_REQUIRED',
    );
  requireThat(
    typeof recoveryCopyPath(approval) === 'string' && recoveryCopyPath(approval).length > 0,
    'REAL_RECOVERY_EVIDENCE_REQUIRED',
  );
  if (localOnlyRecovery(approval)) {
    const waiver = approval.localOnlyRecoveryWaiver;
    requireThat(
      approval.encryptedOffHostCopyVerified === false &&
        approval.offHostVerification === 'not-performed-user-waived',
      'LOCAL_ONLY_RECOVERY_MUST_NOT_CLAIM_OFFHOST',
    );
    requireThat(
      approval.encryptedLocalCopyVerified === true &&
        waiver?.accepted === true &&
        waiver.sameHostLossRiskAccepted === true &&
        waiver.preserveRecoveryFolderUnchanged === true &&
        waiver.authority === 'explicit-user-instruction' &&
        typeof waiver.userInstruction === 'string' &&
        waiver.userInstruction.trim().length >= 20,
      'EXPLICIT_LOCAL_RECOVERY_WAIVER_REQUIRED',
    );
  } else {
    requireThat(
      approval.encryptedOffHostCopyVerified === true,
      'REAL_RECOVERY_PREREQUISITE_MISSING',
    );
    requireThat(
      ['external-drive-confirmed', 'cloud-upload-confirmed'].includes(approval.offHostVerification),
      'REAL_OFFHOST_CONFIRMATION_REQUIRED',
    );
  }
  if (operation === 'rollback')
    requireThat(
      typeof approval.rollbackReceiptSignature === 'string' &&
        /^[a-f0-9]{64}$/.test(approval.rollbackReceiptSignature),
      'SEPARATE_ROLLBACK_AUTHORIZATION_REQUIRED',
    );
  return approval;
}
function validateRecoveryEvidence(approval, evidence) {
  requireThat(
    evidence.backupHash === approval.backupChecksumManifestSHA256 &&
      evidence.restoreHash === approval.restoreVerificationSHA256 &&
      (evidence.recoveryCopyHash ?? evidence.offHostHash) === recoveryCopyHash(approval),
    'REAL_RECOVERY_CHECKSUM_CHANGED',
  );
  const report = evidence.restoreReport;
  requireThat(
    report?.cleanupOwnedTemporaryDatabases === true &&
      Number(report.temporaryDatabasesRemaining) === 0 &&
      report.databases?.length === 2 &&
      report.databases.every(
        (d) =>
          d.rawBsonFingerprintsIdentical === true &&
          d.bsonTypesAndDocumentIdentifiersPreserved === true &&
          d.collectionOptionsAndIndexDefinitionsPreserved === true &&
          d.majorityCommitVerified === true,
      ),
    'REAL_RESTORE_VERIFICATION_REQUIRED',
  );
}
function verifyRecovery(approval) {
  const backup = verifyBackupFiles(files.privateDirectory(approval.backupDirectory));
  const restoreFile = fs.realpathSync(approval.restoreVerificationFile);
  requireThat(
    restoreFile.startsWith(backup.root + path.sep),
    'REAL_RESTORE_EVIDENCE_OUTSIDE_BACKUP',
  );
  const recoveryCopy = fs.realpathSync(recoveryCopyPath(approval)),
    workspace = fs.realpathSync(path.resolve(__dirname, '../../..'));
  requireThat(
    recoveryCopy !== workspace && !recoveryCopy.startsWith(workspace + path.sep),
    'OFFHOST_COPY_IS_WORKSPACE_LOCAL',
  );
  validateRecoveryEvidence(approval, {
    backupHash: backup.checksumManifestSHA256,
    restoreHash: hash(fs.readFileSync(restoreFile)),
    recoveryCopyHash: hash(fs.readFileSync(recoveryCopy)),
    restoreReport: files.read(restoreFile),
  });
}
async function assertBackendsSuspended() {
  for (const [host, port] of ['127.0.0.1', '::1'].flatMap((host) =>
    [3000, 3100].map((port) => [host, port]),
  )) {
    const listening = await new Promise((resolve) => {
      const socket = net.createConnection({ host, port });
      let done = false;
      const finish = (value) => {
        if (!done) {
          done = true;
          socket.destroy();
          resolve(value);
        }
      };
      socket.once('connect', () => finish(true));
      socket.once('error', (error) => finish(error.code !== 'ECONNREFUSED'));
      socket.setTimeout(1500, () => finish(true));
    });
    requireThat(!listening, 'APPLICATION_BACKEND_STILL_LISTENING');
  }
}
async function assertMutationScope(client, proof, confirmation, operation, session) {
  if (!isPersistent(proof)) return assertOwned(client, proof, session);
  validateRealNames(proof);
  requireThat(
    confirmation?.payload?.purpose === PURPOSES[operation],
    'PERSISTENT_EXECUTION_DISABLED',
  );
  requireThat(
    confirmation.digest === hash(confirmation.payload) &&
      equalSignature(confirmation.signature, signature(proof.secret, confirmation.payload)),
    'REAL_AUTHORIZATION_INVALID',
  );
  const authorization = confirmation.payload.authorization;
  validateApproval(
    proof,
    {
      digest: confirmation.payload.previewDigest,
      payload: {
        selected: confirmation.payload.selected,
        sourceFingerprint: authorization?.sourceFingerprint,
        destinationFingerprint: authorization?.destinationFingerprint,
        createdAt: confirmation.payload.previewCreatedAt,
      },
    },
    authorization,
    operation,
  );
  verifyRecovery(authorization);
  await assertReadable(client, proof, session);
  await assertBackendsSuspended();
}
module.exports = {
  PURPOSES,
  isPersistent,
  validateRealNames,
  validateApproval,
  validateRecoveryEvidence,
  assertBackendsSuspended,
  assertMutationScope,
};

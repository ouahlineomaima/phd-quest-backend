// Explicit synthetic-demo rehearsal only. Never accepts a database URI or workspace argument.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const { configuration, ownedDatabase, URI, DATABASE, directory } = require('./config.cjs');
const { DemoClient } = require('./client.cjs');
const { encrypt, decrypt } = require('../research-migration/recovery-envelope.cjs');
const files = require('../research-migration/private-files.cjs');
const { coreHarness } = require('../../test/research-isolation/helpers.cjs');
let stage = 'configuration';
async function main() {
  assert.equal(process.argv.length, 2, 'No override arguments are supported.');
  const config = configuration(),
    client = await new MongoClient(URI).connect(),
    api = new DemoClient();
  let harness;
  try {
    const { db, marker } = await ownedDatabase(client, config);
    assert.equal(db.databaseName, DATABASE);
    assert.equal(marker.seedState, 'complete');
    assert.equal(
      await db
        .collection('focus_sessions')
        .countDocuments({ state: { $in: ['running', 'paused'] } }),
      0,
      'End synthetic timers before upgrading.',
    );
    await api.login(config);
    const structure = await api.request('/roadmap/structure');
    if (structure.modelVersion === 2) {
      console.log('UX demo already uses roadmap V2; no migration or backup replay.');
      return;
    }
    stage = 'source-export';
    const backup = await api.request('/backup/export');
    const suffix = 'roadmap-05b-' + randomUUID(),
      source = path.join(directory, suffix + '.json'),
      encrypted = source + '.enc',
      key = source + '.key.private.ejson',
      restored = source + '.verified.json';
    files.privateDirectory(directory);
    fs.writeFileSync(source, JSON.stringify(backup), { flag: 'wx', mode: 0o600 });
    stage = 'encrypted-recovery';
    const envelope = await encrypt(source, encrypted, key),
      verification = await decrypt(encrypted, restored, key);
    assert.equal(verification.plaintextSHA256, envelope.plaintextSHA256);
    process.env.AUTH_TEST_MONGODB_URI =
      'mongodb://127.0.0.1:27017/phd_quest_auth_test?replicaSet=rs0&directConnection=true';
    stage = 'isolated-rehearsal';
    harness = await coreHarness();
    const actor = await harness.actor('roadmap-recovery@example.test');
    const service = harness.get('modules/backup/business/services/backup.service', 'BackupService');
    stage = 'restore-preview';
    const verified = JSON.parse(fs.readFileSync(restored, 'utf8')),
      preview = await service.preview(verified, actor.context);
    stage = 'isolated-restore';
    await service.restore(
      { backup: verified, ...preview, confirmation: 'REPLACE ALL DATA' },
      actor.context,
    );
    stage = 'restore-integrity';
    const roundtrip = await service.export(actor.context);
    for (const [section, count] of Object.entries(backup.counts))
      if (section !== 'roadmapState')
        assert.equal(roundtrip.counts[section], count, 'Restore count: ' + section);
    assert.deepEqual(
      roundtrip.data.xpTransactions.map((row) => [row.sourceId, row.amount, row.awardedAt]).sort(),
      backup.data.xpTransactions.map((row) => [row.sourceId, row.amount, row.awardedAt]).sort(),
    );
    assert.deepEqual(
      roundtrip.data.roadmapLevels
        .map((row) => [
          row.levelNumber,
          row.status,
          row.completedAt,
          row.checkpoints.map((cp) => [
            cp.id,
            cp.completed,
            cp.validatedAt,
            cp.firstValidatedAt,
            cp.evidence,
          ]),
        ])
        .sort(),
      backup.data.roadmapLevels
        .map((row) => [
          row.levelNumber,
          row.status,
          row.completedAt,
          row.checkpoints.map((cp) => [
            cp.id,
            cp.completed,
            cp.validatedAt,
            cp.firstValidatedAt,
            cp.evidence,
          ]),
        ])
        .sort(),
    );
    await harness.close();
    harness = null;
    stage = 'migration-preview';
    const migration = await api.request('/roadmap/migration/preview', {});
    stage = 'demo-upgrade';
    const result = await api.request('/roadmap/migration/confirm', {
      revision: migration.revision,
      digest: migration.digest,
      fingerprint: migration.fingerprint,
      confirmation: 'UPGRADE ROADMAP',
    });
    assert.equal(result.migration.integrityVerified, true);
    stage = 'post-upgrade-integrity';
    const after = await api.request('/backup/export');
    assert.equal(after.schemaVersion, 2);
    assert.deepEqual(after.data.xpTransactions, backup.data.xpTransactions);
    assert.deepEqual(after.data.dailyActivity, backup.data.dailyActivity);
    assert.deepEqual(after.data.achievements, backup.data.achievements);
    assert.deepEqual(after.data.focusSessions, backup.data.focusSessions);
    files.write(path.join(directory, suffix + '.receipt.private.ejson'), {
      database: DATABASE,
      sourceFingerprint: migration.fingerprint,
      backup: {
        encrypted: path.basename(encrypted),
        key: path.basename(key),
        ...envelope,
        decryptionVerified: true,
        isolatedRestoreVerified: true,
      },
      migration: result.migration,
      counts: after.counts,
    });
    console.log(
      JSON.stringify({
        database: DATABASE,
        encryption: 'AES-256-GCM',
        decryption: 'PASS',
        isolatedRestore: 'PASS',
        migration: 'PASS',
        originalFieldsIntegrity: 'PASS',
        rewardsAndActivity: 'UNCHANGED',
        counts: after.counts,
      }),
    );
  } finally {
    if (harness) await harness.close();
    if (api.jar.size) await api.request('/auth/logout', {});
    await client.close();
  }
}
main().catch((error) => {
  const safe = String(error.message)
    .split('\n')[0]
    .replace(/[a-f0-9]{24}/g, '[id]');
  console.error('Synthetic rehearsal stopped at ' + stage + ': ' + safe);
  process.exitCode = 1;
});

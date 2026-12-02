const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { MongoClient } = require('mongodb');
const argon2 = require('argon2');
const { BSON, RESEARCH, canonical } = require('../../scripts/research-migration/common.cjs');
const engine = require('../../scripts/research-migration/atlas-transfer.cjs');
const recovery = require('../../scripts/research-migration/atlas-recovery.cjs');
const {
  AUTH_INDEXES,
  TRANSFER,
  TRANSIENT,
  settings,
  transferRows,
  validateGraph,
  assertNoCollisions,
} = require('../../scripts/research-migration/atlas-policy.cjs');
const files = require('../../scripts/research-migration/private-files.cjs');
const {
  CORE_INDEXES,
  ACTIVITY_INDEXES,
} = require('../../dist-auth/database/research-persistence.module');
const { projection } = require('../../scripts/research-migration/inspection.cjs');
const rejects = (fn, code) => assert.rejects(fn, (error) => error.code === code);
const throws = (fn, code) => assert.throws(fn, (error) => error.code === code);
const oid = () => new BSON.ObjectId();
const now = new Date('2026-12-02T12:00:00Z');
const localUri = 'mongodb://127.0.0.1:27017/admin?replicaSet=rs0&directConnection=true';

test('Atlas connection policy rejects legacy destinations, TLS overrides and synthetic bypasses', () => {
  const config = {
    mode: 'atlas',
    sourceUri: localUri.replace('/admin?', '/phd_quest_auth_dev?'),
    targetUri:
      'mongodb+srv://fixture:synthetic@fixture.mongodb.net/phd_quest_auth_production?retryWrites=true&w=majority',
    targetDatabaseId: randomUUID(),
  };
  assert.equal(settings(config).targetName, 'phd_quest_auth_production');
  for (const change of [
    { sourceUri: config.sourceUri.replace('phd_quest_auth_dev', 'phd_quest') },
    { targetUri: config.targetUri.replace('phd_quest_auth_production', 'phd_quest_auth_dev') },
    { targetUri: config.targetUri + '&tls=false' },
    { targetUri: config.targetUri + '&dbName=phd_quest' },
    { targetUri: config.targetUri + '&w=1' },
    { targetUri: config.targetUri.replace('fixture.mongodb.net', 'fixture.example.test') },
    { mode: 'synthetic' },
    { targetDatabaseId: undefined },
  ])
    assert.throws(() => settings({ ...config, ...change }));
});

async function fixture(t) {
  assert.equal(
    process.env.ATLAS_SYNTHETIC_URI,
    localUri,
    'Explicit loopback synthetic test connection required',
  );
  const root = files.privateDirectory(process.env.ATLAS_TEST_EVIDENCE),
    keys = files.privateDirectory(process.env.ATLAS_TEST_KEYS);
  const token = randomBytes(16).toString('hex'),
    base = 'phd_quest_atlas_test_' + token;
  const config = {
    mode: 'synthetic',
    sourceUri: localUri.replace('/admin?', `/${base}_source?`),
    targetUri: localUri.replace('/admin?', `/${base}_target?`),
    targetDatabaseId: randomUUID(),
  };
  const client = new MongoClient(localUri, {
    monitorCommands: true,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    socketTimeoutMS: 30000,
    writeConcern: { w: 'majority' },
  });
  await client.connect();
  const names = settings(config),
    created = [];
  t.after(async () => {
    try {
      for (const [name, marker] of created) {
        assert.match(name, /^phd_quest_atlas_test_[a-f0-9]{32}_(source|target)$/);
        assert.ok(
          await client.db(name).collection(marker).findOne({ testOwner: base }),
          'Only fixture-owned databases may be removed',
        );
        await client.db(name).dropDatabase();
      }
    } finally {
      await client.close();
    }
  });
  for (const [role, name] of [
    ['source', names.sourceName],
    ['target', names.targetName],
  ]) {
    const db = client.db(name),
      marker = engine.markerName(role);
    assert.equal((await db.listCollections().toArray()).length, 0);
    await db.collection(marker).insertOne({
      _id: role === 'source' ? 'auth-dev' : 'auth-production',
      application: 'phd-quest-auth',
      version: 1,
      testOwner: base,
      ...(role === 'target' ? { databaseId: config.targetDatabaseId } : {}),
    });
    created.push([name, marker]);
    for (const c of [...TRANSFER, ...TRANSIENT]) await db.createCollection(c);
    for (const index of [...AUTH_INDEXES, ...CORE_INDEXES, ...ACTIVITY_INDEXES])
      await db.collection(index.collection).createIndex(index.key, index.options);
  }
  const source = client.db(names.sourceName),
    target = client.db(names.targetName);
  const passwordHash = await argon2.hash('Synthetic transfer fixture password only');
  async function seed(db, prefix, full) {
    const owner = oid(),
      workspace = oid(),
      goal = oid(),
      skill = oid(),
      category = oid(),
      supervisor = oid();
    const users = [
      {
        _id: owner,
        emailNormalized: prefix + '@example.test',
        displayName: 'Synthetic researcher',
        status: 'active',
        emailVerifiedAt: now,
        timezone: 'Africa/Casablanca',
        credentialVersion: 2,
        authFence: 8,
      },
    ];
    if (full)
      users.push(
        {
          _id: oid(),
          emailNormalized: prefix + '-independent@example.test',
          status: 'active',
          emailVerifiedAt: now,
          credentialVersion: 0,
          authFence: 0,
        },
        {
          _id: oid(),
          emailNormalized: prefix + '-disabled@example.test',
          status: 'disabled',
          emailVerifiedAt: null,
          credentialVersion: 3,
        },
      );
    await db.collection('auth_users').insertMany(users);
    await db.collection('auth_identities').insertMany([
      { _id: oid(), userId: owner, provider: 'password', passwordHash },
      {
        _id: oid(),
        userId: owner,
        provider: 'google',
        issuer: 'https://accounts.google.com',
        subject: prefix + '-synthetic-subject',
      },
    ]);
    await db.collection('workspaces').insertOne({
      _id: workspace,
      createdBy: owner,
      type: 'PERSONAL',
      name: 'Synthetic research workspace',
    });
    await db.collection('workspace_memberships').insertOne({
      _id: oid(),
      userId: owner,
      workspaceId: workspace,
      role: 'OWNER',
      status: 'ACTIVE',
      authorizationFence: 4,
    });
    const scoped = { workspaceId: workspace },
      activity = { ...scoped, userId: owner };
    await db.collection('_application_control').insertOne({
      _id: oid(),
      ...scoped,
      revision: 12,
      journeyInitialization: { templateVersion: 1, source: 'empty', initializedAt: now },
      ...(full ? { migrationReceipt: { legacyEvidence: 'not an Atlas control' } } : {}),
    });
    if (full) {
      const w2 = oid();
      await db.collection('workspaces').insertOne({
        _id: w2,
        createdBy: users[1]._id,
        type: 'PERSONAL',
        name: 'Independent empty workspace',
      });
      await db.collection('workspace_memberships').insertOne({
        _id: oid(),
        userId: users[1]._id,
        workspaceId: w2,
        role: 'OWNER',
        status: 'ACTIVE',
        authorizationFence: 0,
      });
    }
    for (const weekId of ['2026-11-23', '2026-11-30'])
      await db.collection('weekly_plans').insertOne({
        _id: oid(),
        ...scoped,
        weekId,
        tasks: [
          {
            id: 'read-paper',
            title: 'Read a paper',
            status: 'completed',
            actualMinutes: 25,
            firstCompletedAt: now,
          },
        ],
      });
    await db.collection('goals').insertOne({
      _id: goal,
      ...scoped,
      title: 'Synthetic goal',
      status: 'completed',
      linkedTaskIds: ['2026-11-23:read-paper', '2026-11-30:read-paper'],
    });
    const checkpointIdentity = randomUUID();
    await db.collection('roadmap_levels').insertOne({
      _id: oid(),
      ...scoped,
      levelNumber: 0,
      checkpoints: [
        { id: 'research-ready', checkpointIdentity, completed: true, goalIds: [String(goal)] },
      ],
    });
    await db
      .collection('skill_categories')
      .insertOne({ _id: category, ...scoped, title: 'Methods' });
    await db.collection('research_skills').insertOne({
      _id: skill,
      ...scoped,
      categoryId: category,
      prerequisiteIds: [],
      proficiency: 2,
      proficiencyHistory: [{ id: 'history-1', at: now }],
      evidence: [{ id: 'evidence-1', notes: 'Synthetic evidence' }],
      associations: [
        { sourceType: 'research_goal', sourceId: String(goal) },
        { sourceType: 'roadmap_checkpoint', sourceId: '0:research-ready', checkpointIdentity },
      ],
    });
    await db.collection('skill_tree_state').insertOne({ _id: oid(), ...scoped, revision: 2 });
    await db
      .collection('supervisors')
      .insertOne({ _id: supervisor, ...scoped, name: 'Synthetic supervisor' });
    await db.collection('supervisor_meetings').insertOne({
      _id: oid(),
      ...scoped,
      supervisorIds: [supervisor],
      goalIds: [goal],
      checkpointRefs: [{ levelNumber: 0, checkpointId: 'research-ready', checkpointIdentity }],
      actions: [{ id: 'action-1', linkedTaskIds: ['2026-11-30:read-paper'] }],
      notes: 'Synthetic meeting history',
    });
    await db.collection('focus_sessions').insertOne({
      _id: oid(),
      ...activity,
      sessionId: randomUUID(),
      state: 'completed',
      endedAt: now,
      focusedSeconds: 1500,
      appliedAt: now,
      appliedMinutes: 25,
      taskRef: '2026-11-30:read-paper',
    });
    await db.collection('xp_transactions').insertOne({
      _id: oid(),
      ...activity,
      amount: 20,
      sourceType: 'task',
      sourceId: '2026-11-30:read-paper',
      createdAt: now,
    });
    await db.collection('daily_activity').insertOne({
      _id: oid(),
      ...activity,
      date: '2026-12-02',
      taskCompletionCount: 1,
      events: [{ eventId: prefix + '-event', sourceId: '2026-11-30:read-paper' }],
    });
    await db
      .collection('achievements')
      .insertOne({ _id: oid(), ...activity, code: 'first-task', unlockedAt: now });
    for (const c of TRANSIENT)
      await db.collection(c).insertOne({
        _id: oid(),
        userId: owner,
        fixtureTransient: true,
        expiresAt: new Date('2099-01-01'),
      });
    return { owner, workspace, goal, passwordHash };
  }
  const from = await seed(source, 'source-' + token, true),
    to = await seed(target, 'target-' + token, false);
  const pins = await engine.inspect(client, client, config),
    proof = engine.createProof(config, pins);
  const prepared = async () => {
    const preview = await engine.preview(client, client, config, proof);
    const retained = await recovery.prepareRecovery(
      client,
      client,
      config,
      proof,
      preview,
      root,
      keys,
    );
    const approval = engine.approve(proof, preview, {
      approved: true,
      operation: 'transfer',
      previewDigest: preview.digest,
      writersStopped: true,
      directWritersClosed: true,
      localRecoveryExceptionAccepted: true,
      approvedAt: new Date(),
    });
    return { preview, recovery: retained, approval };
  };
  return {
    client,
    source,
    target,
    config,
    proof,
    names,
    from,
    to,
    prepared,
    root,
    keys,
    journal: () => path.join(root, randomUUID() + '.attempt.private.ejson'),
  };
}

test('Guarded Atlas transfer with isolated synthetic databases', { timeout: 180000 }, async (t) => {
  const h = await fixture(t),
    { client, source, target, config, proof, names } = h;
  const originalSource = await engine.capture(client, names.sourceName),
    originalTarget = await engine.capture(client, names.targetName);
  let prepared, receipt;
  await t.test('inspection and dry-run send no write commands', async () => {
    const mutations = [];
    const observer = (event) => {
      if (
        [
          'insert',
          'update',
          'delete',
          'create',
          'createIndexes',
          'drop',
          'dropDatabase',
          'commitTransaction',
        ].includes(event.commandName)
      )
        mutations.push(event.commandName);
    };
    client.on('commandStarted', observer);
    try {
      const pins = await engine.inspect(client, client, config);
      assert.equal(pins.target.markerUuid.length, 32);
      const p = await engine.preview(client, client, config, proof);
      assert.equal(p.payload.counts.auth_users, 3);
      assert.equal(p.payload.counts.workspaces, 2);
      assert.deepEqual(p.payload.warnings, []);
    } finally {
      client.off('commandStarted', observer);
    }
    assert.deepEqual(mutations, []);
  });
  await t.test(
    'both encrypted backups decrypt and restore with exact BSON and indexes',
    async () => {
      prepared = await h.prepared();
      assert.equal(prepared.recovery.payload.restoreVerified, true);
      await recovery.verifyRecoveryFiles(proof, prepared.recovery);
      for (const record of Object.values(prepared.recovery.payload.records)) {
        assert.notEqual(path.dirname(record.keyFile), path.dirname(record.encrypted));
        assert.equal(fs.readFileSync(record.encrypted).subarray(0, 8).toString(), 'PHDQREC1');
      }
    },
  );
  await t.test('missing, altered and expired operator approvals are rejected', async () => {
    throws(
      () => engine.approve(proof, prepared.preview, {}),
      'EXPLICIT_OPERATOR_APPROVAL_REQUIRED',
    );
    await rejects(
      () =>
        engine.transfer(
          client,
          client,
          config,
          proof,
          prepared.preview,
          { ...prepared.approval, digest: '0'.repeat(64) },
          prepared.recovery,
          h.journal(),
        ),
      'SIGNED_DOCUMENT_INVALID',
    );
    const expired = engine.signed(proof, {
      ...prepared.approval.payload,
      createdAt: new Date(Date.now() - 31 * 60000),
    });
    await rejects(
      () =>
        engine.transfer(
          client,
          client,
          config,
          proof,
          prepared.preview,
          expired,
          prepared.recovery,
          h.journal(),
        ),
      'APPROVAL_EXPIRED',
    );
    const wrong = engine.signed(proof, {
      ...prepared.approval.payload,
      previewDigest: '0'.repeat(64),
    });
    await rejects(
      () =>
        engine.transfer(
          client,
          client,
          config,
          proof,
          prepared.preview,
          wrong,
          prepared.recovery,
          h.journal(),
        ),
      'APPROVAL_BINDING_CHANGED',
    );
  });
  await t.test(
    'UUID replacement and production database identity mismatch refuse access',
    async () => {
      const marker = await target
        .collection('_auth_production')
        .findOne({ _id: 'auth-production' });
      await target
        .collection('_auth_production')
        .updateOne({ _id: marker._id }, { $set: { databaseId: randomUUID() } });
      await rejects(
        () => engine.preview(client, client, config, proof),
        'DATABASE_MARKER_MISMATCH',
      );
      await target.collection('_auth_production').replaceOne({ _id: marker._id }, marker);
      const wrong = {
        ...proof,
        pins: { ...proof.pins, target: { ...proof.pins.target, markerUuid: '0'.repeat(32) } },
      };
      await rejects(
        () => engine.preview(client, client, config, wrong),
        'DATABASE_IDENTITY_CHANGED',
      );
    },
  );
  await t.test(
    'email/Google/record collisions and dangling cross-workspace links are rejected',
    () => {
      const from = transferRows(originalSource),
        to = transferRows(originalTarget);
      const email = {
        ...to,
        auth_users: [{ ...to.auth_users[0], emailNormalized: from.auth_users[0].emailNormalized }],
      };
      throws(() => assertNoCollisions(from, email), 'ACCOUNT_OR_HISTORY_COLLISION');
      const google = {
        ...to,
        auth_identities: [
          {
            ...to.auth_identities[1],
            issuer: from.auth_identities[1].issuer,
            subject: from.auth_identities[1].subject,
          },
        ],
      };
      throws(() => assertNoCollisions(from, google), 'ACCOUNT_OR_HISTORY_COLLISION');
      throws(() => assertNoCollisions(from, from), 'RECORD_ID_COLLISION');
      throws(
        () =>
          validateGraph({
            ...from,
            goals: [{ ...from.goals[0], linkedTaskIds: ['2026-11-30:missing'] }],
          }),
        'RESEARCH_GRAPH_INVALID',
      );
      throws(
        () =>
          validateGraph({
            ...from,
            focus_sessions: [{ ...from.focus_sessions[0], state: 'paused' }],
          }),
        'ACTIVE_TIMER_REFUSED',
      );
      throws(
        () =>
          validateGraph({
            ...from,
            goals: [{ ...from.goals[0], workspaceId: from.workspaces[1]._id }],
          }),
        'RESEARCH_GRAPH_INVALID',
      );
    },
  );
  await t.test('backup tampering fails authenticated verification', async () => {
    const record = prepared.recovery.payload.records.source,
      original = fs.readFileSync(record.encrypted),
      bad = Buffer.from(original);
    bad[25] ^= 1;
    fs.writeFileSync(record.encrypted, bad);
    try {
      await rejects(
        () => recovery.verifyRecoveryFiles(proof, prepared.recovery),
        'ENCRYPTED_BACKUP_CHANGED',
      );
    } finally {
      fs.writeFileSync(record.encrypted, original);
    }
  });
  await t.test(
    'fresh source or target changes invalidate fingerprint-bound execution',
    async () => {
      await source
        .collection('goals')
        .updateOne({ _id: h.from.goal }, { $set: { title: 'Changed since approval' } });
      await rejects(
        () =>
          engine.transfer(
            client,
            client,
            config,
            proof,
            prepared.preview,
            prepared.approval,
            prepared.recovery,
            h.journal(),
          ),
        'SOURCE_CHANGED',
      );
      await source
        .collection('goals')
        .updateOne({ _id: h.from.goal }, { $set: { title: 'Synthetic goal' } });
      await target
        .collection('goals')
        .updateOne({ _id: h.to.goal }, { $set: { title: 'New production research' } });
      await rejects(
        () =>
          engine.transfer(
            client,
            client,
            config,
            proof,
            prepared.preview,
            prepared.approval,
            prepared.recovery,
            h.journal(),
          ),
        'TARGET_CHANGED',
      );
      await target
        .collection('goals')
        .updateOne({ _id: h.to.goal }, { $set: { title: 'Synthetic goal' } });
    },
  );
  await t.test('transaction rolls back all inserts on a later unique-index failure', async () => {
    // Source and target have matching additional unique constraints, so preview
    // is safe to prepare, but a non-identity research collision aborts the write.
    for (const db of [source, target])
      await db
        .collection('goals')
        .createIndex({ title: 1 }, { unique: true, name: 'fixture_unique_title' });
    // Use a separate proof/run so retained recovery artifacts are never overwritten.
    const second = engine.createProof(config, proof.pins),
      p2 = await engine.preview(client, client, config, second);
    const r2 = await recovery.prepareRecovery(client, client, config, second, p2, h.root, h.keys);
    const a = engine.approve(second, p2, {
      approved: true,
      operation: 'transfer',
      previewDigest: p2.digest,
      writersStopped: true,
      directWritersClosed: true,
      localRecoveryExceptionAccepted: true,
      approvedAt: new Date(),
    });
    const baseline = (await engine.capture(client, names.targetName)).fingerprint;
    await assert.rejects(
      () => engine.transfer(client, client, config, second, p2, a, r2, h.journal()),
      (error) => error.code === 11000,
    );
    assert.equal((await engine.capture(client, names.targetName)).fingerprint, baseline);
    for (const db of [source, target])
      await db.collection('goals').dropIndex('fixture_unique_title');
  });
  await t.test(
    'transfer preserves credentials, research projections, target data and source data',
    async () => {
      const journal = h.journal();
      receipt = await engine.transfer(
        client,
        client,
        config,
        proof,
        prepared.preview,
        prepared.approval,
        prepared.recovery,
        journal,
      );
      assert.ok(fs.existsSync(journal + '.receipt'));
      assert.equal(
        (await engine.capture(client, names.sourceName)).fingerprint,
        originalSource.fingerprint,
      );
      const after = await engine.capture(client, names.targetName),
        rows = transferRows(after),
        imported = Object.fromEntries(
          TRANSFER.map((c) => [
            c,
            rows[c].filter((row) => receipt.payload.importedIds[c].includes(String(row._id))),
          ]),
        );
      const before = transferRows(originalSource),
        scope = (r) =>
          Object.fromEntries(
            RESEARCH.map((c) => [
              c,
              r[c].filter((row) => String(row.workspaceId) === String(h.from.workspace)),
            ]),
          );
      assert.equal(
        canonical(projection(scope(imported), '2026-12-02')),
        canonical(projection(scope(before), '2026-12-02')),
      );
      const identity = await target
        .collection('auth_identities')
        .findOne({ userId: h.from.owner, provider: 'password' });
      assert.equal(identity.passwordHash, h.from.passwordHash);
      assert.equal(
        await argon2.verify(identity.passwordHash, 'Synthetic transfer fixture password only'),
        true,
      );
      assert.equal(
        (await target.collection('auth_users').findOne({ _id: h.from.owner })).credentialVersion,
        2,
      );
      assert.equal(
        (await target.collection('workspace_memberships').findOne({ userId: h.from.owner }))
          .authorizationFence,
        4,
      );
      const control = await target
        .collection('_application_control')
        .findOne({ workspaceId: h.from.workspace });
      assert.equal(control.revision, 12);
      assert.equal(control.migrationReceipt, undefined);
      assert.equal(control.journeyInitialization.source, 'empty');
      for (const c of TRANSIENT)
        assert.equal(await target.collection(c).countDocuments({ userId: h.from.owner }), 0);
      assert.equal(await target.collection('_auth_development').countDocuments(), 0);
      assert.equal(
        (await target.collection('_auth_production').findOne({ _id: 'auth-production' }))
          .databaseId,
        config.targetDatabaseId,
      );
      for (const c of TRANSFER)
        for (const hex of originalTarget.rows[c]) assert.ok(after.rows[c].includes(hex));
      assert.deepEqual(await engine.verifyTransfer(client, client, config, proof, receipt), {
        exactPostState: true,
      });
      await assert.rejects(
        () =>
          engine.transfer(
            client,
            client,
            config,
            proof,
            prepared.preview,
            prepared.approval,
            prepared.recovery,
            journal,
          ),
        (error) => error.code === 'EEXIST',
      );
    },
  );
  const compensation = () =>
    engine.approve(
      proof,
      prepared.preview,
      {
        approved: true,
        operation: 'compensate',
        previewDigest: prepared.preview.digest,
        writersStopped: true,
        directWritersClosed: true,
        localRecoveryExceptionAccepted: true,
        approvedAt: new Date(),
      },
      'compensate',
      receipt,
    );
  await t.test(
    'compensation refuses subsequent research activity and account changes',
    async () => {
      await target
        .collection('_application_control')
        .updateOne({ workspaceId: h.from.workspace }, { $inc: { revision: 1 } });
      await rejects(
        () =>
          engine.compensate(
            client,
            client,
            config,
            proof,
            prepared.preview,
            receipt,
            compensation(),
          ),
        'COMPENSATION_STATE_CHANGED',
      );
      await target
        .collection('_application_control')
        .updateOne({ workspaceId: h.from.workspace }, { $inc: { revision: -1 } });
      await target
        .collection('auth_users')
        .updateOne({ _id: h.from.owner }, { $inc: { authFence: 1 } });
      await rejects(
        () =>
          engine.compensate(
            client,
            client,
            config,
            proof,
            prepared.preview,
            receipt,
            compensation(),
          ),
        'COMPENSATION_STATE_CHANGED',
      );
      await target
        .collection('auth_users')
        .updateOne({ _id: h.from.owner }, { $inc: { authFence: -1 } });
    },
  );
  await t.test(
    'new imported-user sessions block compensation; unrelated transient expiry does not alter durable state',
    async () => {
      const session = { _id: oid(), userId: h.from.owner, expiresAt: new Date('2099-01-01') };
      await target.collection('auth_sessions').insertOne(session);
      await rejects(
        () =>
          engine.compensate(
            client,
            client,
            config,
            proof,
            prepared.preview,
            receipt,
            compensation(),
          ),
        'COMPENSATION_AUTH_ACTIVITY',
      );
      await target.collection('auth_sessions').deleteOne({ _id: session._id });
      await target.collection('auth_rate_limits').deleteMany({ fixtureTransient: true });
      assert.deepEqual(await engine.verifyTransfer(client, client, config, proof, receipt), {
        exactPostState: true,
      });
    },
  );
  await t.test(
    'guarded compensation restores original durable target without source writes',
    async () => {
      assert.deepEqual(
        await engine.compensate(
          client,
          client,
          config,
          proof,
          prepared.preview,
          receipt,
          compensation(),
        ),
        { compensated: true, originalTargetRestored: true },
      );
      assert.equal(
        (await engine.capture(client, names.targetName)).fingerprint,
        originalTarget.fingerprint,
      );
      assert.equal(
        (await engine.capture(client, names.sourceName)).fingerprint,
        originalSource.fingerprint,
      );
      await rejects(
        () =>
          engine.compensate(
            client,
            client,
            config,
            proof,
            prepared.preview,
            receipt,
            compensation(),
          ),
        'COMPENSATION_STATE_CHANGED',
      );
    },
  );
});

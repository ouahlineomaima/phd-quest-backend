const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { fixture } = require('./helpers.cjs');
const { BSON, RESEARCH, hash } = require('../../scripts/research-migration/common.cjs');
const { snapshot, datasetDigest } = require('../../scripts/research-migration/snapshot.cjs');
const { assertOwned, validateNames } = require('../../scripts/research-migration/safety.cjs');
const engine = require('../../scripts/research-migration/engine.cjs');
const rejectsCode = (fn, code) => assert.rejects(fn, (e) => e.code === code);

test(
  'Stage F migration: verified retained-backup round trip, transaction, provenance and compensation',
  { timeout: 240000 },
  async (t) => {
    const h = await fixture(t);
    let prepared, result;
    const initial = await snapshot(h.client, [h.proof.source, h.proof.destination]);
    await t.test(
      'all retained checksums, 176 restored records and 84 original index definitions verify',
      () => {
        assert.equal(h.recovery.checksumFilesVerified, 84);
        assert.equal(
          h.recovery.databases.reduce((n, d) => n + d.recordsVerified, 0),
          176,
        );
        assert.equal(
          h.recovery.databases.reduce((n, d) => n + d.indexes, 0),
          84,
        );
        assert.ok(h.recovery.databases.every((d) => d.rawBsonIdentical));
      },
    );
    await t.test(
      'preview and explicit confirmation are read-only and use immutable binding',
      async () => {
        const mutations = [];
        const observe = (e) => {
          if (
            [
              'insert',
              'update',
              'delete',
              'findAndModify',
              'create',
              'createIndexes',
              'drop',
              'dropDatabase',
              'commitTransaction',
            ].includes(e.commandName)
          )
            mutations.push(e.commandName);
        };
        h.client.on('commandStarted', observe);
        prepared = await h.prepared();
        h.client.off('commandStarted', observe);
        assert.equal(
          mutations.length,
          0,
          'Preview must send no mutation command; server TTL is independent',
        );
        assert.equal(prepared.p.payload.report.errors.length, 0);
        assert.equal(
          Object.values(prepared.p.payload.report.counts).reduce((n, c) => n + c, 0),
          142,
        );
        assert.throws(
          () =>
            engine.confirm(
              h.proof,
              prepared.p,
              { ...h.selected, workspaceId: new BSON.ObjectId().toHexString() },
              prepared.p.digest,
            ),
          (e) => e.code === 'DESTINATION_CONFIRMATION_MISMATCH',
        );
      },
    );
    await t.test('CLI preview and confirmation execute against only proof-owned namespaces', () => {
      const bindingFile = path.join(h.root, h.proof.runId + '-cli-binding.private.ejson'),
        previewFile = path.join(h.root, h.proof.runId + '-cli-preview.private.ejson'),
        confirmationFile = path.join(h.root, h.proof.runId + '-cli-confirmation.private.ejson');
      h.write(h.proof.runId + '-cli-binding.private.ejson', h.selected);
      for (const args of [
        ['preview', '--proof', h.proofFile, '--binding', bindingFile, '--out', previewFile],
        [
          'confirm',
          '--proof',
          h.proofFile,
          '--preview',
          previewFile,
          '--binding',
          bindingFile,
          '--digest',
          prepared.p.digest,
          '--out',
          confirmationFile,
        ],
      ]) {
        // Use the actual CLI preview digest, not another preview's creation timestamp.
        if (args[0] === 'confirm')
          args[args.indexOf('--digest') + 1] =
            require('../../scripts/research-migration/private-files.cjs').read(previewFile).digest;
        const child = spawnSync(process.execPath, ['scripts/research-migration/cli.cjs', ...args], {
          cwd: path.resolve(__dirname, '../..'),
          env: process.env,
          encoding: 'utf8',
          windowsHide: true,
        });
        assert.equal(child.status, 0, 'CLI must succeed without exposing private output');
      }
    });
    await t.test(
      'persistent inspection proof and signed preview are read-only; real execution and confirmation remain disabled',
      async () => {
        const { createInspectionProof } = require('../../scripts/research-migration/safety.cjs'),
          proof = await createInspectionProof(h.client),
          mutations = [];
        const observe = (e) => {
          if (
            [
              'insert',
              'update',
              'delete',
              'findAndModify',
              'create',
              'createIndexes',
              'drop',
              'dropDatabase',
              'commitTransaction',
            ].includes(e.commandName)
          )
            mutations.push(e.commandName);
        };
        h.client.on('commandStarted', observe);
        const p = await engine.preview(h.client, proof, h.selected);
        h.client.off('commandStarted', observe);
        assert.equal(mutations.length, 0);
        assert.equal(p.payload.executionPolicy, 'read-only');
        assert.throws(
          () => engine.confirm(proof, p, h.selected, p.digest),
          (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
        );
        for (const action of ['execute', 'rollback'])
          await rejectsCode(
            () => engine[action](h.client, proof, p, {}),
            'PERSISTENT_EXECUTION_DISABLED',
          );
        h.write(h.proof.runId + '-persistent-readonly-preview.private.ejson', p);
      },
    );
    await t.test(
      'one majority transaction preserves all 142 research records and auth, exposing no partial rows',
      async () => {
        prepared = await h.prepared();
        result = await engine.execute(h.client, h.proof, prepared.p, prepared.c, {
          afterCollection: async (c) => {
            if (c === 'goals')
              assert.equal(
                await h.client
                  .db(h.proof.destination)
                  .collection('goals')
                  .countDocuments({ workspaceId: new BSON.ObjectId(h.selected.workspaceId) }),
                0,
              );
          },
        });
        assert.equal(result.outcome, 'committed');
        assert.equal(result.verifiedResearchRecords, 142);
        assert.equal(result.unrelatedRecordsVerified, true);
        assert.equal(result.revision, 3);
        h.write(h.proof.runId + '-full-rehearsal-preview.private.ejson', prepared.p);
        h.write(h.proof.runId + '-full-rehearsal-confirmation.private.ejson', prepared.c);
        h.write(h.proof.runId + '-full-rehearsal-result.private.ejson', result);
      },
    );
    await t.test(
      'committed replay is a verified no-op with no duplicate reward, receipt or revision',
      async () => {
        const before = await h.digest();
        const replay = await engine.execute(h.client, h.proof, prepared.p, prepared.c);
        assert.equal(replay.outcome, 'already_applied');
        assert.equal(await h.digest(), before);
      },
    );
    await t.test(
      'receipt tampering and injected rollback failure cannot erase migration effects',
      async () => {
        const db = h.client.db(h.proof.destination),
          filter = { workspaceId: new BSON.ObjectId(h.selected.workspaceId) },
          control = await db.collection('_application_control').findOne(filter);
        await db
          .collection('_application_control')
          .updateOne(filter, { $set: { 'migrationReceipt.sourceFingerprint': '0'.repeat(64) } });
        await rejectsCode(
          () => engine.rollback(h.client, h.proof, prepared.p, prepared.c),
          'MIGRATION_RECEIPT_MISMATCH',
        );
        await db.collection('_application_control').replaceOne(filter, control);
        const before = await h.digest();
        await rejectsCode(
          () =>
            engine.rollback(h.client, h.proof, prepared.p, prepared.c, {
              beforeCommit: () => {
                const e = new Error('injected');
                e.code = 'INJECTED_FAILURE';
                throw e;
              },
            }),
          'INJECTED_FAILURE',
        );
        assert.equal(await h.digest(), before);
      },
    );
    await t.test(
      'rollback refuses subsequent workspace revision or unversioned record changes',
      async () => {
        const db = h.client.db(h.proof.destination),
          filter = { workspaceId: new BSON.ObjectId(h.selected.workspaceId) },
          control = await db.collection('_application_control').findOne(filter);
        await db.collection('_application_control').updateOne(filter, { $inc: { revision: 1 } });
        const before = await h.digest();
        await rejectsCode(
          () => engine.rollback(h.client, h.proof, prepared.p, prepared.c),
          'LATER_WORKSPACE_ACTIVITY',
        );
        assert.equal(await h.digest(), before);
        await db.collection('_application_control').replaceOne(filter, control);
        const goal = await db.collection('goals').findOne(filter);
        await db
          .collection('goals')
          .updateOne({ _id: goal._id }, { $set: { title: 'Synthetic subsequent research' } });
        const changed = await h.digest();
        await rejectsCode(
          () => engine.rollback(h.client, h.proof, prepared.p, prepared.c),
          'MIGRATED_RECORD_MISMATCH',
        );
        assert.equal(await h.digest(), changed);
        await db.collection('goals').replaceOne({ _id: goal._id }, goal);
      },
    );
    await t.test(
      'guarded compensation removes only imported effects and preserves later legitimate account changes',
      async () => {
        const db = h.client.db(h.proof.destination),
          userId = new BSON.ObjectId(h.selected.userId);
        await db
          .collection('auth_users')
          .updateOne(
            { _id: userId },
            { $set: { displayName: 'Synthetic legitimate account change' } },
          );
        const userBefore = hash(
          BSON.serialize(await db.collection('auth_users').findOne({ _id: userId })),
        );
        const rolled = await engine.rollback(h.client, h.proof, prepared.p, prepared.c, {
          afterCommit: () => {
            const e = new Error('simulated');
            e.code = 'SIMULATED_AMBIGUOUS_COMMIT';
            throw e;
          },
        });
        assert.equal(rolled.revision, 4);
        assert.equal(rolled.outcome, 'rolled_back_after_ambiguous_acknowledgement');
        assert.equal((await engine.status(h.client, h.proof, prepared.p)).outcome, 'rolled_back');
        assert.equal(
          hash(BSON.serialize(await db.collection('auth_users').findOne({ _id: userId }))),
          userBefore,
        );
        for (const c of RESEARCH)
          assert.equal(
            await db
              .collection(c)
              .countDocuments({ workspaceId: new BSON.ObjectId(h.selected.workspaceId) }),
            0,
          );
        const control = await db
          .collection('_application_control')
          .findOne({ workspaceId: new BSON.ObjectId(h.selected.workspaceId) });
        assert.equal(control.journeyInitialization.source, 'empty');
        assert.equal(control.migrationReceipt.outcome, 'rolled_back');
        assert.equal(
          datasetDigest(await snapshot(h.client, [h.proof.source]), h.proof.source),
          datasetDigest(initial, h.proof.source),
        );
        await rejectsCode(
          () => engine.execute(h.client, h.proof, prepared.p, prepared.c),
          'MIGRATION_RECEIPT_MISMATCH',
        );
      },
    );
  },
);

test(
  'Stage F migration: namespace, preview, data and concurrency refusal with injected transaction failures',
  { timeout: 300000 },
  async (t) => {
    const h = await fixture(t);
    let prepared = await h.prepared();
    const src = h.client.db(h.proof.source),
      dst = h.client.db(h.proof.destination);
    await t.test(
      'real database names, missing proof and forged ownership cannot authorize writes',
      async () => {
        for (const source of [
          'phd_quest',
          'phd_quest_auth_dev',
          'admin',
          'phd_quest_f2_source_not-a-uuid',
        ])
          assert.throws(
            () => validateNames(source, h.proof.destination),
            (e) => e.code === 'PERSISTENT_EXECUTION_DISABLED',
          );
        for (const command of ['execute', 'rollback'])
          await rejectsCode(
            () =>
              engine[command](
                h.client,
                { ...h.proof, source: 'phd_quest' },
                prepared.p,
                prepared.c,
              ),
            'PERSISTENT_EXECUTION_DISABLED',
          );
        await rejectsCode(() => assertOwned(h.client, null), 'OWNERSHIP_PROOF_REQUIRED');
        await rejectsCode(
          () => assertOwned(h.client, { ...h.proof, secret: 'a'.repeat(64) }),
          'OWNERSHIP_PROOF_REQUIRED',
        );
        await rejectsCode(
          () =>
            assertOwned(h.client, {
              ...h.proof,
              identities: { ...h.proof.identities, source: 'wrong' },
            }),
          'DATABASE_IDENTITY_CHANGED',
        );
      },
    );
    await t.test(
      'modified signed preview, mismatched confirmation and expired preview refuse without mutation',
      async () => {
        const before = await h.digest(),
          modified = structuredClone(prepared.p);
        modified.payload.destinationRevision++;
        await rejectsCode(
          () => engine.execute(h.client, h.proof, modified, prepared.c),
          'MODIFIED_PREVIEW',
        );
        const { signature, hash } = require('../../scripts/research-migration/common.cjs'),
          old = {
            ...prepared.p,
            payload: { ...prepared.p.payload, createdAt: new Date(Date.now() - 3600000) },
          };
        old.digest = hash(old.payload);
        old.signature = signature(h.proof.secret, old.payload);
        await rejectsCode(
          () => engine.execute(h.client, h.proof, old, prepared.c),
          'EXPIRED_PREVIEW',
        );
        await rejectsCode(
          () => engine.execute(h.client, h.proof, prepared.p, {}),
          'DESTINATION_CONFIRMATION_REQUIRED',
        );
        assert.equal(await h.digest(), before);
      },
    );
    await t.test('wrong immutable destination identity refuses preview', async () => {
      await rejectsCode(
        () =>
          engine.preview(h.client, h.proof, {
            ...h.selected,
            googleIdentityId: new BSON.ObjectId().toHexString(),
          }),
        'DESTINATION_IDENTITY_INVALID',
      );
    });
    await t.test(
      'incompatible destination indexes are refused without attempting persistent DDL',
      async () => {
        const collection = dst.collection('weekly_plans');
        await collection.dropIndex('weekly_plan_workspace_week_unique');
        await rejectsCode(
          () => engine.preview(h.client, h.proof, h.selected),
          'INCOMPATIBLE_DESTINATION_INDEX',
        );
        await collection.createIndex(
          { workspaceId: 1, weekId: 1 },
          { unique: true, name: 'weekly_plan_workspace_week_unique' },
        );
      },
    );
    await t.test('nonempty destination and preserved-root collision are reported', async () => {
      const g = await src.collection('goals').findOne();
      await dst
        .collection('goals')
        .insertOne({ ...g, workspaceId: new BSON.ObjectId(h.selected.workspaceId) });
      const p = await engine.preview(h.client, h.proof, h.selected);
      assert.ok(p.payload.report.errors.includes('ROOT_IDENTIFIER_COLLISION'));
      assert.ok(p.payload.report.errors.includes('DESTINATION_NOT_EMPTY'));
      assert.throws(
        () => engine.confirm(h.proof, p, h.selected, p.digest),
        (e) => e.code === 'PREVIEW_NOT_EXECUTABLE',
      );
      await dst.collection('goals').deleteOne({ _id: g._id });
    });
    await t.test('dangling and duplicate links are rejected without repairing source', async () => {
      const g = await src.collection('goals').findOne();
      for (const links of [['2099-01-01:missing'], ['2099-01-01:missing', '2099-01-01:missing']]) {
        await src.collection('goals').updateOne({ _id: g._id }, { $set: { linkedTaskIds: links } });
        const p = await engine.preview(h.client, h.proof, h.selected);
        assert.ok(p.payload.report.errors.includes('RELATIONSHIP_DEFECT'));
      }
      await src.collection('goals').replaceOne({ _id: g._id }, g);
    });
    await t.test(
      'active source timer and owner timer across destination workspaces block execution',
      async () => {
        const f = await src.collection('focus_sessions').findOne();
        await src
          .collection('focus_sessions')
          .updateOne(
            { _id: f._id },
            { $set: { state: 'running', activeSlot: 'workspace', endedAt: null } },
          );
        assert.ok(
          (await engine.preview(h.client, h.proof, h.selected)).payload.report.errors.includes(
            'ACTIVE_TIMER',
          ),
        );
        await src.collection('focus_sessions').replaceOne({ _id: f._id }, f);
        const row = {
          ...f,
          _id: new BSON.ObjectId(),
          sessionId: randomUUID(),
          workspaceId: new BSON.ObjectId(),
          userId: new BSON.ObjectId(h.selected.userId),
          state: 'running',
          activeSlot: 'workspace',
          endedAt: null,
        };
        await dst.collection('workspaces').insertOne({
          _id: row.workspaceId,
          name: 'Synthetic additional workspace',
          type: 'SHARED',
          createdBy: row.userId,
        });
        const membershipId = new BSON.ObjectId();
        await dst.collection('workspace_memberships').insertOne({
          _id: membershipId,
          workspaceId: row.workspaceId,
          userId: row.userId,
          role: 'OWNER',
          status: 'ACTIVE',
          authorizationFence: 0,
        });
        await dst.collection('focus_sessions').insertOne(row);
        assert.ok(
          (await engine.preview(h.client, h.proof, h.selected)).payload.report.errors.includes(
            'ACTIVE_TIMER',
          ),
        );
        await dst.collection('focus_sessions').deleteOne({ _id: row._id });
        await dst.collection('workspace_memberships').deleteOne({ _id: membershipId });
        await dst.collection('workspaces').deleteOne({ _id: row.workspaceId });
      },
    );
    await t.test(
      'global focus UUID collisions outside the selected workspace refuse migration',
      async () => {
        const f = await src.collection('focus_sessions').findOne(),
          membership = await dst
            .collection('workspace_memberships')
            .findOne({ workspaceId: { $ne: new BSON.ObjectId(h.selected.workspaceId) } });
        const row = {
          ...f,
          _id: new BSON.ObjectId(),
          userId: membership.userId,
          workspaceId: membership.workspaceId,
        };
        await dst.collection('focus_sessions').insertOne(row);
        assert.ok(
          (await engine.preview(h.client, h.proof, h.selected)).payload.report.errors.includes(
            'FOCUS_IDENTIFIER_COLLISION',
          ),
        );
        await dst.collection('focus_sessions').deleteOne({ _id: row._id });
      },
    );
    await t.test(
      'stale source or destination previews refuse without partial inserts',
      async () => {
        const g = await src.collection('goals').findOne();
        prepared = await h.prepared();
        await src
          .collection('goals')
          .updateOne({ _id: g._id }, { $set: { title: 'Synthetic source edit' } });
        await rejectsCode(
          () => engine.execute(h.client, h.proof, prepared.p, prepared.c),
          'STALE_SOURCE',
        );
        await src.collection('goals').replaceOne({ _id: g._id }, g);
        prepared = await h.prepared();
        const ctrl = await dst.collection('_application_control').findOne();
        await dst
          .collection('_application_control')
          .updateOne({ _id: ctrl._id }, { $inc: { revision: 1 } });
        await rejectsCode(
          () => engine.execute(h.client, h.proof, prepared.p, prepared.c),
          'STALE_DESTINATION',
        );
        await dst.collection('_application_control').replaceOne({ _id: ctrl._id }, ctrl);
      },
    );
    for (const stage of ['control', ...RESEARCH])
      await t.test(
        'injected failure after ' + stage + ' rolls back all inserts and provenance',
        async () => {
          prepared = await h.prepared();
          const before = await h.digest(),
            injected = () => {
              const e = new Error('injected');
              e.code = 'INJECTED_FAILURE';
              throw e;
            };
          await rejectsCode(
            () =>
              engine.execute(h.client, h.proof, prepared.p, prepared.c, {
                afterControl: stage === 'control' ? injected : undefined,
                afterCollection: (c) => {
                  if (c === stage) injected();
                },
              }),
            'INJECTED_FAILURE',
          );
          assert.equal(await h.digest(), before);
        },
      );
    await t.test(
      'concurrent source edit after transaction snapshot is caught by fresh independent precommit read',
      async () => {
        prepared = await h.prepared();
        const g = await src.collection('goals').findOne(),
          before = await snapshot(h.client, [h.proof.destination]);
        await rejectsCode(
          () =>
            engine.execute(h.client, h.proof, prepared.p, prepared.c, {
              beforeCommit: async () =>
                src
                  .collection('goals')
                  .updateOne(
                    { _id: g._id },
                    { $set: { title: 'Concurrent synthetic source write' } },
                  ),
            }),
          'STALE_SOURCE',
        );
        assert.equal(
          datasetDigest(await snapshot(h.client, [h.proof.destination]), h.proof.destination),
          datasetDigest(before, h.proof.destination),
        );
        await src.collection('goals').replaceOne({ _id: g._id }, g);
      },
    );
    await t.test(
      'concurrent destination change after preflight invalidates transaction prerequisites',
      async () => {
        prepared = await h.prepared();
        const ctrl = await dst.collection('_application_control').findOne();
        await rejectsCode(
          () =>
            engine.execute(h.client, h.proof, prepared.p, prepared.c, {
              afterPreflight: async () =>
                dst
                  .collection('_application_control')
                  .updateOne({ _id: ctrl._id }, { $inc: { revision: 1 } }),
            }),
          'STALE_DESTINATION',
        );
        assert.equal(await dst.collection('goals').countDocuments(), 0);
        await dst.collection('_application_control').replaceOne({ _id: ctrl._id }, ctrl);
      },
    );
    await t.test(
      'lost successful commit acknowledgement resolves durable receipt, then replay is a no-op',
      async () => {
        prepared = await h.prepared();
        const result = await engine.execute(h.client, h.proof, prepared.p, prepared.c, {
          afterCommit: () => {
            const e = new Error('simulated');
            e.code = 'SIMULATED_AMBIGUOUS_COMMIT';
            throw e;
          },
        });
        assert.equal(result.outcome, 'committed_after_ambiguous_acknowledgement');
        const before = await h.digest();
        assert.equal(
          (await engine.execute(h.client, h.proof, prepared.p, prepared.c)).outcome,
          'already_applied',
        );
        assert.equal(await h.digest(), before);
      },
    );
  },
);

test(
  'Stage F migration: competing executions serialize through scoped control',
  { timeout: 120000 },
  async (t) => {
    const h = await fixture(t),
      prepared = await h.prepared();
    await t.test(
      'only one simultaneous migration can commit and no partial duplicate can survive',
      async () => {
        const outcomes = await Promise.allSettled([
          engine.execute(h.client, h.proof, prepared.p, prepared.c),
          engine.execute(h.client, h.proof, prepared.p, prepared.c),
        ]);
        assert.equal(
          outcomes.filter((r) => r.status === 'fulfilled' && r.value.outcome === 'committed')
            .length,
          1,
        );
        const verified = await engine.verify(h.client, h.proof, prepared.p, {
          strictUnrelated: true,
        });
        assert.equal(verified.verifiedResearchRecords, 142);
        assert.equal(verified.revision, 3);
      },
    );
  },
);

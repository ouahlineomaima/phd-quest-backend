const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { fixture } = require('./helpers.cjs');
const { BSON, RESEARCH, hash } = require('../../scripts/research-migration/common.cjs');
const { snapshot, datasetDigest } = require('../../scripts/research-migration/snapshot.cjs');
const { records } = require('../../scripts/research-migration/inspection.cjs');
const engine = require('../../scripts/research-migration/engine.cjs');
const { environment, Client, verified, PASSWORD } = require('../auth/helpers.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const {
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const ok = (r, status = 200) => {
  if (r.status !== status)
    require('../../scripts/research-migration/private-files.cjs').write(
      require('node:path').join(
        process.env.MIGRATION_EVIDENCE_DIR,
        'api-failure-' + randomUUID() + '.private.ejson',
      ),
      r,
    );
  assert.equal(
    r.status,
    status,
    'Unexpected status from isolated synthetic API; diagnostic retained privately',
  );
  return r.body;
};
class Clock extends AuthClock {
  now() {
    return new Date(this.instant);
  }
  constructor() {
    super();
    this.instant = Date.now();
  }
}
async function runtime(t, origin = 'http://localhost:3199') {
  const h = await fixture(t, { syntheticDestination: true }),
    clock = new Clock();
  const uri = new URL(h.uri);
  uri.pathname = '/' + h.proof.destination;
  const env = environment({
    AUTH_MONGODB_URI: uri.href,
    AUTH_TEST_OWNER: h.proof.runId,
    AUTH_PUBLIC_ORIGIN: origin,
    AUTH_ALLOWED_ORIGINS: origin,
    AUTH_RATE_SESSION_IP: '1000',
    AUTH_RATE_SESSION_ACCOUNT: '1000',
    AUTH_RATE_FLOW_IP: '1000',
  });
  const app = await createAuthApplication(env, clock, false);
  h.beforeCleanup(() => app.close());
  await app.listen(0, '127.0.0.1');
  const connection = app.get(require('@nestjs/mongoose').getConnectionToken()),
    previousNow = connection.base.now;
  connection.base.now = () => clock.now();
  h.beforeCleanup(async () => {
    try {
      await app.close();
    } finally {
      connection.base.now = previousNow;
    }
  });
  const base = await app.getUrl(),
    mail = app.get(EMAIL_DELIVERY),
    auth = { mail },
    db = h.client.db(h.proof.destination);
  const actor = async (email) => {
    const client = new Client(base, origin);
    await verified(auth, client, email);
    const user = await db.collection('auth_users').findOne({ emailNormalized: email }),
      membership = await db.collection('workspace_memberships').findOne({ userId: user._id });
    return { client, user, membership, email };
  };
  const owner = await actor('migration-owner@example.test'),
    other = await actor('migration-other@example.test');
  await db.collection('auth_identities').insertOne({
    _id: new BSON.ObjectId(),
    userId: owner.user._id,
    provider: 'google',
    issuer: 'https://accounts.google.com',
    subject: 'synthetic-migration-' + randomUUID(),
    createdAt: clock.now(),
    updatedAt: clock.now(),
  });
  ok(await owner.client.request('/research/initialization/empty', {}), 201);
  const identities = await db
    .collection('auth_identities')
    .find({ userId: owner.user._id })
    .toArray();
  h.selected = {
    userId: String(owner.user._id),
    workspaceId: String(owner.membership.workspaceId),
    membershipId: String(owner.membership._id),
    googleIdentityId: String(identities.find((i) => i.provider === 'google')._id),
    passwordIdentityId: String(identities.find((i) => i.provider === 'password')._id),
  };
  const before = await snapshot(h.client, [h.proof.source]),
    source = records(before, h.proof.source),
    p = await engine.preview(h.client, h.proof, h.selected);
  assert.equal(p.payload.report.errors.length, 0);
  const c = engine.confirm(h.proof, p, h.selected, p.digest);
  const migration = await engine.execute(h.client, h.proof, p, c);
  assert.equal(migration.verifiedResearchRecords, 142);
  return {
    ...h,
    app,
    clock,
    base,
    db,
    owner,
    other,
    source,
    origin,
    PASSWORD,
    actor,
    sourceFingerprint: datasetDigest(before, h.proof.source),
    async sourceUnchanged() {
      return (
        datasetDigest(await snapshot(h.client, [h.proof.source]), h.proof.source) ===
        datasetDigest(before, h.proof.source)
      );
    },
    async scopeDigest(actor = owner) {
      const filter = { workspaceId: actor.membership.workspaceId };
      const rows = {};
      for (const collection of RESEARCH)
        rows[collection] = await db
          .collection(collection)
          .find(filter, { raw: true })
          .sort({ _id: 1 })
          .toArray();
      return hash(Buffer.concat(Object.values(rows).flat()));
    },
    async revision(actor = owner) {
      return (
        (
          await db
            .collection('_application_control')
            .findOne({ workspaceId: actor.membership.workspaceId })
        )?.revision ?? 0
      );
    },
  };
}
module.exports = { runtime, ok };

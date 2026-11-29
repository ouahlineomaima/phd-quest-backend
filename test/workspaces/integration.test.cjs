const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { harness, register, verified, tokenFrom, PASSWORD } = require('../auth/helpers.cjs');
const { mockOidc } = require('../auth/mock-oidc.cjs');
const {
  WorkspacesRepository,
} = require('../../dist-auth/modules/workspaces/persistence/repositories/workspaces.repository');
const {
  WorkspacesService,
} = require('../../dist-auth/modules/workspaces/business/services/workspaces.service');
const {
  PasswordService,
} = require('../../dist-auth/modules/auth/business/services/password.service');
const { UserStatus } = require('../../dist-auth/modules/users/persistence/enums/user-status.enum');
const { digest } = require('../../dist-auth/modules/auth/business/services/auth-crypto');
const repo = (h) => h.app.get(WorkspacesRepository);
const service = (h) => h.app.get(WorkspacesService);
async function counts(h) {
  const r = repo(h);
  return [await r.workspaces.countDocuments(), await r.memberships.countDocuments()];
}
async function rawActive(h, email) {
  return h.repo.transaction(async (tx) => {
    const user = await h.users.create(email, 'Existing 博士', tx, UserStatus.Active, h.clock.now());
    await h.repo.createIdentity(
      {
        userId: user._id,
        provider: 'password',
        passwordHash: await h.app.get(PasswordService).hash(PASSWORD),
      },
      tx,
    );
    return user;
  });
}
async function snapshot(h) {
  const r = repo(h);
  return JSON.stringify({
    workspaces: await r.workspaces.find().sort({ _id: 1 }).lean(),
    memberships: await r.memberships.find().sort({ _id: 1 }).lean(),
  });
}

test('workspace activation, persistence and compatibility', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const a = h.client(),
    email = 'workspace@example.test',
    r = repo(h);
  let token, user, workspace;
  await t.test(
    'pending registration creates no workspace; verification atomically provisions Unicode personal OWNER',
    async () => {
      token = await register(h, a, email, 'Zoë 博士 🧠');
      assert.deepEqual(await counts(h), [0, 0]);
      assert.equal((await a.request('/workspaces/current')).status, 401);
      assert.equal((await a.request('/auth/email/verify', { token })).status, 200);
      assert.deepEqual(await counts(h), [1, 1]);
      user = await h.users.byEmail(email);
      workspace = await r.personal(user._id);
      assert.equal(workspace.name, 'Zoë 博士 🧠 Workspace');
      const membership = await r.memberships.findOne().lean();
      assert.equal(membership.role, 'OWNER');
      assert.equal(membership.status, 'ACTIVE');
      assert.equal((await a.request('/auth/login', { email, password: PASSWORD })).status, 200);
      const current = await a.request('/workspaces/current');
      assert.equal(current.status, 200);
      assert.deepEqual(current.body, {
        id: workspace._id.toString(),
        name: 'Zoë 博士 🧠 Workspace',
        type: 'PERSONAL',
        role: 'OWNER',
      });
    },
  );
  await t.test(
    'Mongo partial personal uniqueness, pair uniqueness and efficient indexes are enforced',
    async () => {
      await assert.rejects(
        () =>
          r.workspaces.create({
            name: 'Duplicate Workspace',
            type: 'PERSONAL',
            createdBy: user._id,
          }),
        (e) => e.code === 11000,
      );
      await assert.rejects(
        () =>
          r.memberships.create({
            workspaceId: workspace._id,
            userId: user._id,
            role: 'OWNER',
            status: 'ACTIVE',
          }),
        (e) => e.code === 11000,
      );
      const extra = await r.workspaces.create({
        name: 'Reserved Shared Workspace',
        type: 'SHARED',
        createdBy: user._id,
      });
      assert.ok(extra);
      await r.workspaces.deleteOne({ _id: extra._id });
      const indexes = await r.workspaces.collection.indexes();
      assert.ok(indexes.some((i) => i.unique && i.partialFilterExpression?.type === 'PERSONAL'));
      assert.ok(
        (await r.memberships.collection.indexes()).some(
          (i) => i.name === 'workspace_memberships_user',
        ),
      );
    },
  );
  await t.test(
    'GET and repeated login reuse workspace without renaming or authorization-state writes',
    async () => {
      const original = await snapshot(h);
      await a.request('/workspaces/current');
      h.clock.advance(16 * 60000);
      assert.equal((await a.request('/workspaces/current')).status, 200);
      assert.equal(await snapshot(h), original);
      await h.users.model.updateOne(
        { _id: user._id },
        { $set: { displayName: 'Updated Profile' } },
      );
      await a.flow();
      assert.equal((await a.request('/auth/login', { email, password: PASSWORD })).status, 200);
      assert.equal((await a.request('/workspaces/current')).body.name, 'Zoë 博士 🧠 Workspace');
      assert.equal(await snapshot(h), original);
    },
  );
  await t.test(
    'existing eligible Stage B account provisions only upon successful authentication',
    async () => {
      const old = await rawActive(h, 'existing@example.test');
      assert.equal(await r.workspaces.countDocuments({ createdBy: old._id }), 0);
      const b = h.client();
      await b.flow();
      assert.equal(
        (
          await b.request('/auth/login', {
            email: 'existing@example.test',
            password: 'incorrect password',
          })
        ).status,
        401,
      );
      assert.equal(await r.workspaces.countDocuments({ createdBy: old._id }), 0);
      assert.equal(
        (await b.request('/auth/login', { email: 'existing@example.test', password: PASSWORD }))
          .status,
        200,
      );
      assert.equal(await r.workspaces.countDocuments({ createdBy: old._id }), 1);
      assert.equal((await b.request('/workspaces/current')).body.name, 'Existing 博士 Workspace');
    },
  );
  await t.test(
    'concurrent trusted provisioning and concurrent login create one workspace/membership',
    async () => {
      const old = await rawActive(h, 'concurrent@example.test');
      const values = await Promise.all(
        Array.from({ length: 6 }, () =>
          h.repo.transaction((tx) => service(h).ensurePersonal(old._id, tx)),
        ),
      );
      assert.equal(new Set(values.map((w) => w._id.toString())).size, 1);
      const clients = Array.from({ length: 3 }, () => h.client());
      await Promise.all(clients.map((c) => c.flow()));
      const results = await Promise.all(
        clients.map((c) =>
          c.request('/auth/login', { email: 'concurrent@example.test', password: PASSWORD }),
        ),
      );
      assert.ok(results.every((v) => v.status === 200));
      assert.equal(await r.workspaces.countDocuments({ createdBy: old._id }), 1);
      assert.equal(await r.memberships.countDocuments({ userId: old._id }), 1);
    },
  );
  await t.test(
    'membership insertion failure rolls back activation, token consumption and workspace insertion',
    async () => {
      const b = h.client(),
        verification = await register(h, b, 'rollback@example.test');
      const original = r.memberships.create;
      let invoked = false;
      r.memberships.create = async () => {
        invoked = true;
        throw new Error('Synthetic member insertion failure');
      };
      try {
        assert.equal((await b.request('/auth/email/verify', { token: verification })).status, 500);
      } finally {
        r.memberships.create = original;
      }
      assert.equal(invoked, true);
      const pending = await h.users.byEmail('rollback@example.test');
      assert.equal(pending.status, UserStatus.Unverified);
      assert.equal(pending.emailVerifiedAt, null);
      assert.equal(await r.workspaces.countDocuments({ createdBy: pending._id }), 0);
      assert.equal(await r.memberships.countDocuments({ userId: pending._id }), 0);
      const action = await h.repo.tokens.findOne({ tokenHash: digest(verification) }).lean();
      assert.equal(action.consumedAt, null);
      assert.equal((await b.request('/auth/email/verify', { token: verification })).status, 200);
    },
  );
  await t.test(
    'disabled and unverified users cannot provision, including direct trusted service calls',
    async () => {
      const pending = await h.users.byEmail('rollback@example.test');
      await h.repo.transaction((tx) => h.users.disable(pending._id, tx));
      const before = await snapshot(h);
      await assert.rejects(
        () => h.repo.transaction((tx) => service(h).ensurePersonal(pending._id, tx)),
        (e) => e.getStatus() === 401,
      );
      const c = h.client();
      await register(h, c, 'pending@example.test');
      const unverified = await h.users.byEmail('pending@example.test');
      await assert.rejects(
        () => h.repo.transaction((tx) => service(h).ensurePersonal(unverified._id, tx)),
        (e) => e.getStatus() === 401,
      );
      assert.equal(await snapshot(h), before);
    },
  );
  await t.test(
    'runtime collection allowlist contains no initialized research records or operational revision',
    async () => {
      const names = (await h.repo.connection.db.listCollections().toArray())
        .map((x) => x.name)
        .sort();
      assert.deepEqual(
        names,
        [
          '_test_owner',
          ...require('../../dist-auth/database/research-scope').CORE_COLLECTIONS,
          ...require('../../dist-auth/database/research-scope').ACTIVITY_COLLECTIONS,
          'auth_users',
          'auth_identities',
          'auth_sessions',
          'auth_tokens',
          'auth_rate_limits',
          'workspaces',
          'workspace_memberships',
        ].sort(),
      );
      assert.equal(
        await h.repo.connection.db.collection('_application_control').countDocuments(),
        0,
      );
    },
  );
});

test('workspace authorization and safe current-workspace contract', async (t) => {
  const h = await harness({ AUTH_RATE_LOGIN_ACCOUNT: '50' });
  t.after(() => h.close());
  const a = h.client(),
    b = h.client(),
    r = repo(h);
  await verified(h, a, 'owner-a@example.test');
  await verified(h, b, 'owner-b@example.test');
  const userA = await h.users.byEmail('owner-a@example.test'),
    userB = await h.users.byEmail('owner-b@example.test'),
    workspaceA = await r.personal(userA._id),
    workspaceB = await r.personal(userB._id),
    memberA = await r.memberships.collection.findOne({ userId: userA._id });
  await t.test(
    'independent users resolve distinct workspaces; forged identity/role/permission selectors are ignored',
    async () => {
      const response = await a.request(
        '/workspaces/current?workspaceId=' +
          workspaceB._id +
          '&userId=' +
          userB._id +
          '&role=OWNER&permissions=*',
        undefined,
        {
          headers: {
            'X-Workspace-Id': workspaceB._id.toString(),
            'X-User-Id': userB._id.toString(),
            'X-Role': 'OWNER',
            'X-Permissions': '*',
          },
        },
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.id, workspaceA._id.toString());
      assert.equal((await b.request('/workspaces/current')).body.id, workspaceB._id.toString());
      assert.notEqual(workspaceA._id.toString(), workspaceB._id.toString());
      assert.deepEqual(Object.keys(response.body).sort(), ['id', 'name', 'role', 'type']);
    },
  );
  await t.test(
    'missing and unsupported memberships deny GET and login without repairing or issuing sessions',
    async () => {
      for (const mutation of [
        { role: 'ADMIN' },
        { role: 'MEMBER' },
        { role: 'VIEWER' },
        { role: 'UNKNOWN' },
        { status: 'INACTIVE' },
        { userId: userB._id },
        { workspaceId: new Types.ObjectId() },
      ]) {
        await r.memberships.collection.updateOne({ _id: memberA._id }, { $set: mutation });
        const corrupted = await snapshot(h),
          sessionCount = await h.repo.sessions.countDocuments();
        assert.equal((await a.request('/workspaces/current')).status, 403);
        assert.equal((await a.request('/auth/me')).status, 200);
        await a.flow();
        assert.equal(
          (await a.request('/auth/login', { email: 'owner-a@example.test', password: PASSWORD }))
            .status,
          403,
        );
        assert.equal(await h.repo.sessions.countDocuments(), sessionCount);
        assert.equal(await snapshot(h), corrupted);
        await r.memberships.collection.replaceOne({ _id: memberA._id }, memberA);
      }
      await r.memberships.collection.deleteOne({ _id: memberA._id });
      const before = await snapshot(h);
      assert.equal((await a.request('/workspaces/current')).status, 403);
      await a.flow();
      assert.equal(
        (await a.request('/auth/login', { email: 'owner-a@example.test', password: PASSWORD }))
          .status,
        403,
      );
      assert.equal(await snapshot(h), before);
      await r.memberships.collection.insertOne(memberA);
    },
  );
  await t.test(
    'conflicting additional membership and SHARED workspace cannot grant access',
    async () => {
      const extra = await r.memberships.create({
        workspaceId: workspaceA._id,
        userId: userB._id,
        role: 'OWNER',
        status: 'ACTIVE',
      });
      assert.equal((await a.request('/workspaces/current')).status, 403);
      assert.equal((await b.request('/workspaces/current')).status, 403);
      await r.memberships.deleteOne({ _id: extra._id });
      await r.workspaces.collection.updateOne(
        { _id: workspaceA._id },
        { $set: { type: 'SHARED' } },
      );
      assert.equal((await a.request('/workspaces/current')).status, 403);
      await a.flow();
      assert.equal(
        (await a.request('/auth/login', { email: 'owner-a@example.test', password: PASSWORD }))
          .status,
        403,
      );
      await r.workspaces.collection.updateOne(
        { _id: workspaceA._id },
        { $set: { type: 'PERSONAL' } },
      );
    },
  );
  await t.test(
    'legacy session with missing workspace gets 403; GET never recreates, next login provisions',
    async () => {
      await r.memberships.deleteOne({ _id: memberA._id });
      await r.workspaces.deleteOne({ _id: workspaceA._id });
      const before = await snapshot(h);
      assert.equal((await a.request('/workspaces/current')).status, 403);
      assert.equal(await snapshot(h), before);
      assert.equal((await a.request('/auth/me')).status, 200);
      await a.flow();
      assert.equal(
        (await a.request('/auth/login', { email: 'owner-a@example.test', password: PASSWORD }))
          .status,
        200,
      );
      assert.equal((await a.request('/workspaces/current')).status, 200);
      assert.equal(await r.workspaces.countDocuments({ createdBy: userA._id }), 1);
    },
  );
  await t.test(
    'password recovery preserves existing workspace and inactive membership without elevation',
    async () => {
      const current = await r.personal(userA._id),
        membership = await r.memberships.findOne({ userId: userA._id }).lean();
      await r.memberships.collection.updateOne(
        { _id: membership._id },
        { $set: { status: 'INACTIVE' } },
      );
      const before = await snapshot(h);
      const recovery = h.client();
      await recovery.flow();
      await recovery.request('/auth/password/forgot', { email: 'owner-a@example.test' });
      const token = tokenFrom(h.mail.messages.at(-1)),
        password = PASSWORD + ' renewed';
      assert.equal(
        (
          await recovery.request('/auth/password/reset', {
            token,
            password,
            passwordConfirmation: password,
          })
        ).status,
        200,
      );
      assert.equal(await snapshot(h), before);
      assert.equal((await a.request('/workspaces/current')).status, 401);
      assert.equal(
        (await recovery.request('/auth/login', { email: 'owner-a@example.test', password })).status,
        403,
      );
      assert.equal((await r.personal(userA._id))._id.toString(), current._id.toString());
    },
  );
  await t.test(
    'disabled and unauthenticated callers cannot access workspace or research routes',
    async () => {
      await h.repo.transaction((tx) => h.users.disable(userB._id, tx));
      assert.equal((await b.request('/workspaces/current')).status, 401);
      assert.equal((await h.client().request('/workspaces/current')).status, 401);
      for (const path of [
        '/weekly-plans',
        '/goals',
        '/roadmap',
        '/research-skills',
        '/backup/export',
        '/focus-sessions/current',
      ])
        assert.equal((await b.request(path)).status, 401);
      assert.equal((await b.request('/workspaces')).status, 404);
      assert.equal((await b.request('/workspaces/create', {})).status, 404);
    },
  );
});

test('workspace lifecycle uses the existing real mock OIDC validation path', async (t) => {
  const provider = await mockOidc();
  t.after(() => provider.close());
  const h = await harness({
    AUTH_GOOGLE_CLIENT_ID: 'mock-client',
    AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
    AUTH_OIDC_TEST_ISSUER: provider.issuer,
  });
  t.after(() => h.close());
  const r = repo(h);
  async function google(client, claims, link = false) {
    if (!link) await client.flow();
    const start = await client.request(
      link ? '/auth/identities/google/link' : '/auth/google/start',
      {},
    );
    assert.equal(start.status, 200);
    const query = provider.authorize(start.body.authorizationUrl, claims);
    return client.request('/auth/google/callback?' + query);
  }
  await t.test(
    'verified Google creation provisions exactly once and repeat authentication reuses it',
    async () => {
      const a = h.client();
      assert.equal(
        (await google(a, { sub: 'eligible-google', email: 'eligible@gmail.com' })).status,
        200,
      );
      const first = await a.request('/workspaces/current');
      assert.equal(first.status, 200);
      assert.deepEqual(await counts(h), [1, 1]);
      const before = await snapshot(h);
      assert.equal(
        (await google(a, { sub: 'eligible-google', email: 'eligible@gmail.com' })).status,
        200,
      );
      assert.equal(await snapshot(h), before);
      assert.equal((await a.request('/workspaces/current')).body.id, first.body.id);
    },
  );
  await t.test(
    'third-party Google account waits for PhD Quest verification before provisioning',
    async () => {
      const a = h.client();
      assert.equal(
        (await google(a, { sub: 'pending-google', email: 'third-party@external.test' })).body
          .verificationRequired,
        true,
      );
      assert.deepEqual(await counts(h), [1, 1]);
      assert.equal((await a.request('/workspaces/current')).status, 401);
      const token = tokenFrom(h.mail.messages.at(-1));
      assert.equal((await a.request('/auth/email/verify', { token })).status, 200);
      assert.deepEqual(await counts(h), [2, 2]);
    },
  );
  await t.test(
    'Google account/identity/workspace/membership creation rolls back together on member failure',
    async () => {
      const a = h.client(),
        before = await counts(h),
        original = r.memberships.create;
      r.memberships.create = async () => {
        throw new Error('Synthetic membership failure');
      };
      try {
        assert.equal(
          (await google(a, { sub: 'rollback-google', email: 'rollback@gmail.com' })).status,
          400,
        );
      } finally {
        r.memberships.create = original;
      }
      assert.equal(await h.users.byEmail('rollback@gmail.com'), null);
      assert.equal(await h.repo.identities.countDocuments({ subject: 'rollback-google' }), 0);
      assert.deepEqual(await counts(h), before);
    },
  );
  await t.test(
    'explicit identity linking preserves workspace identity and existing membership status',
    async () => {
      const a = h.client();
      await verified(h, a, 'link-owner@example.test');
      const user = await h.users.byEmail('link-owner@example.test');
      await r.memberships.collection.updateOne(
        { userId: user._id },
        { $set: { status: 'INACTIVE' } },
      );
      const before = await snapshot(h);
      assert.equal(
        (await google(a, { sub: 'linked-google', email: 'link-owner@example.test' }, true)).body
          .linked,
        true,
      );
      assert.equal(await snapshot(h), before);
      assert.equal((await a.request('/workspaces/current')).status, 403);
    },
  );
});

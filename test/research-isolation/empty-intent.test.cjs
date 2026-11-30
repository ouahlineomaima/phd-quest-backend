const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const { Client, PASSWORD } = require('../auth/helpers.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const {
  CORE_COLLECTIONS,
  ACTIVITY_COLLECTIONS,
} = require('../../dist-auth/database/research-scope');
const route = '/research/initialization';
const ok = (response, status = 200) => {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
};
test(
  'explicit empty intent remains atomic, scoped, persistent and compatible with later setup',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    let second;
    t.after(async () => {
      if (second) await second.close();
      await h.close();
    });
    const a = await h.actor('empty-a@example.test'),
      b = await h.actor('empty-b@example.test');
    await t.test(
      'concurrent explicit choices persist only intent and keep another user unchanged',
      async () => {
        const results = await Promise.all(
          Array.from({ length: 4 }, () => a.client.request(route + '/empty', {})),
        );
        for (const response of results) assert.equal(ok(response, 201).state, 'empty');
        const intent = ok(await a.client.request(route));
        assert.equal(intent.canInitialize, true);
        assert.equal(ok(await b.client.request(route)).state, 'not_requested');
        assert.equal(await h.connection.collection('_application_control').countDocuments(), 1);
        for (const name of [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].filter(
          (n) => n !== '_application_control',
        ))
          assert.equal(await h.connection.collection(name).countDocuments(), 0, name);
        assert.deepEqual(ok(await a.client.request(route + '/empty', {}), 201), intent);
      },
    );
    await t.test(
      'a second actual API instance and newly authenticated browser see the same intent',
      async () => {
        second = await createAuthApplication(h.env, h.clock, false);
        await second.listen(0, '127.0.0.1');
        const client = new Client(await second.getUrl(), h.env.AUTH_PUBLIC_ORIGIN);
        await client.flow();
        ok(
          await client.request('/auth/login', {
            email: 'empty-a@example.test',
            password: PASSWORD,
          }),
        );
        assert.equal(ok(await client.request(route)).state, 'empty');
      },
    );
    await t.test(
      'empty never deletes custom records; later explicit defaults preserve them',
      async () => {
        const goal = ok(
          await a.client.request('/goals', { title: 'Retain custom research', scope: 'research' }),
          201,
        );
        ok(await a.client.request(route + '/empty', {}), 201);
        assert.equal(
          ok(await a.client.request('/goals')).some((row) => row.id === goal.id),
          true,
        );
        const result = ok(await a.client.request(route, {}), 201);
        assert.equal(result.state, 'initialized');
        assert.equal(
          ok(await a.client.request('/goals')).some((row) => row.id === goal.id),
          true,
        );
        assert.equal(ok(await a.client.request(route + '/empty', {}), 201).state, 'initialized');
      },
    );
    await t.test(
      'restore intent wins and empty cannot override or seed an intentionally empty restore',
      async () => {
        const backup = ok(await b.client.request('/backup/export'));
        const preview = ok(await b.client.request('/backup/preview', { backup }), 201);
        ok(
          await b.client.request('/backup/import', {
            backup,
            confirmation: 'REPLACE ALL DATA',
            digest: preview.digest,
            revision: preview.revision,
          }),
          201,
        );
        assert.equal(ok(await b.client.request(route + '/empty', {}), 201).state, 'restored');
        assert.equal(ok(await b.client.request(route, {}), 201).state, 'restored');
        for (const name of [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].filter(
          (n) => n !== '_application_control',
        ))
          assert.equal(
            await h.connection
              .collection(name)
              .countDocuments({ workspaceId: new Types.ObjectId(b.context.workspaceId) }),
            0,
            name,
          );
      },
    );
    await t.test('missing CSRF, unknown fields and anonymous choices are rejected', async () => {
      assert.equal((await h.client().request(route + '/empty', {})).status, 401);
      assert.equal(
        (await a.client.request(route + '/empty', { workspaceId: b.context.workspaceId })).status,
        400,
      );
      assert.equal(
        (await a.client.request(route + '/empty', {}, { headers: { 'X-CSRF-Token': 'bad' } }))
          .status,
        403,
      );
      const own = await a.client.request('/auth/me');
      const me = ok(own);
      assert.deepEqual(me.methods, ['password']);
      assert.equal(own.headers.get('X-PhDQ-User'), a.context.userId);
      assert.equal(own.headers.get('X-PhDQ-Session'), a.context.identity.sessionId);
      const spoofed = await a.client.request(route, undefined, {
        headers: {
          'X-PhDQ-User': b.context.userId,
          'X-PhDQ-Workspace': b.context.workspaceId,
          'X-PhDQ-Session': 'spoofed',
        },
      });
      ok(spoofed);
      assert.equal(spoofed.headers.get('X-PhDQ-Workspace'), a.context.workspaceId);
      assert.equal(spoofed.headers.get('X-PhDQ-Session'), a.context.identity.sessionId);
      const anonymous = await h.client().request('/auth/me');
      assert.equal(anonymous.status, 401);
      assert.equal(anonymous.headers.get('X-PhDQ-User'), null);
      assert.deepEqual(Object.keys(me).sort(), ['methods', 'user']);
      assert.doesNotMatch(JSON.stringify(me), /passwordHash|tokenHash|issuer|subject/);
    });
    await t.test('failure after intent write rolls back both intent and revision', async () => {
      const c = await h.actor('empty-rollback@example.test');
      const repository = h.get(
        'modules/research-initialization/persistence/repositories/research-initialization.repository',
        'ResearchInitializationRepository',
      );
      const mark = repository.mark.bind(repository);
      repository.mark = async (...args) => {
        await mark(...args);
        throw Error('Synthetic transaction failure');
      };
      try {
        assert.equal((await c.client.request(route + '/empty', {})).status, 500);
      } finally {
        repository.mark = mark;
      }
      assert.equal(
        await h.connection
          .collection('_application_control')
          .countDocuments({ workspaceId: new Types.ObjectId(c.context.workspaceId) }),
        0,
      );
    });
    for (const kind of ['session', 'credential', 'account', 'membership'])
      await t.test(kind + ' revocation before the fence prevents empty intent', async () => {
        const c = await h.actor('empty-race-' + kind + '@example.test');
        let entered, release;
        const waiting = new Promise((r) => (entered = r)),
          gate = new Promise((r) => (release = r));
        const fence = h.users.fence.bind(h.users);
        let first = true;
        h.users.fence = async (...args) => {
          if (first) {
            first = false;
            entered();
            await gate;
          }
          return fence(...args);
        };
        const pending = c.client.request(route + '/empty', {});
        try {
          await waiting;
          if (kind === 'session')
            await h
              .get('modules/auth/business/services/session.service', 'SessionService')
              .logout(c.context.identity);
          if (kind === 'credential')
            await h.repo.transaction(async (s) =>
              h.users.changeCredentialVersion(await h.users.byId(c.context.userId, s), s),
            );
          if (kind === 'account')
            await h.repo.transaction((s) =>
              h.users.disable(new Types.ObjectId(c.context.userId), s),
            );
          if (kind === 'membership')
            await h.repo.transaction((s) =>
              h
                .get(
                  'modules/workspaces/persistence/repositories/workspaces.repository',
                  'WorkspacesRepository',
                )
                .memberships.updateOne(
                  { workspaceId: c.context.workspaceId, userId: c.context.userId },
                  { $set: { status: 'INACTIVE' } },
                  { session: s },
                ),
            );
        } finally {
          release();
          h.users.fence = fence;
        }
        assert.equal((await pending).status, kind === 'membership' ? 403 : 401);
        assert.equal(
          await h.connection
            .collection('_application_control')
            .countDocuments({ workspaceId: new Types.ObjectId(c.context.workspaceId) }),
          0,
        );
      });
  },
);

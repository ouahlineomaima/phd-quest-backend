const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
const {
  CORE_COLLECTIONS,
  ACTIVITY_COLLECTIONS,
} = require('../../dist-auth/database/research-scope');
test(
  'explicit initialization HTTP writes retain transactional revocation ordering',
  { timeout: 180000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    for (const kind of ['session', 'credential', 'account', 'membership'])
      await t.test(kind + ' revocation wins before the initialization fence', async () => {
        const a = await h.actor('initialize-' + kind + '@example.test');
        let entered, release;
        const waiting = new Promise((r) => (entered = r)),
          gate = new Promise((r) => (release = r));
        const original = h.users.fence.bind(h.users);
        let first = true;
        h.users.fence = async (...args) => {
          if (first) {
            first = false;
            entered();
            await gate;
          }
          return original(...args);
        };
        const pending = a.client.request('/research/initialization', {});
        try {
          await waiting;
          if (kind === 'session')
            await h
              .get('modules/auth/business/services/session.service', 'SessionService')
              .logout(a.context.identity);
          if (kind === 'credential')
            await h.repo.transaction(async (s) =>
              h.users.changeCredentialVersion(await h.users.byId(a.context.userId, s), s),
            );
          if (kind === 'account')
            await h.repo.transaction((s) =>
              h.users.disable(new Types.ObjectId(a.context.userId), s),
            );
          if (kind === 'membership')
            await h.repo.transaction((s) =>
              h
                .get(
                  'modules/workspaces/persistence/repositories/workspaces.repository',
                  'WorkspacesRepository',
                )
                .memberships.updateOne(
                  { workspaceId: a.context.workspaceId, userId: a.context.userId },
                  { $set: { status: 'INACTIVE' } },
                  { session: s },
                ),
            );
        } finally {
          release();
          h.users.fence = original;
        }
        assert.equal((await pending).status, kind === 'membership' ? 403 : 401);
        for (const name of [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS])
          assert.equal(
            await h.connection
              .collection(name)
              .countDocuments({ workspaceId: new Types.ObjectId(a.context.workspaceId) }),
            0,
            name,
          );
      });
  },
);

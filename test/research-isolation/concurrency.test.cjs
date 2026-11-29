const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('./helpers.cjs');
function barrier() {
  let enter, release;
  const entered = new Promise((resolve) => {
    enter = resolve;
  });
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  return {
    entered,
    release,
    pause: async () => {
      enter();
      await waiting;
    },
  };
}
test('transactional research authority races', { timeout: 120000 }, async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const memberships = h.get(
    'modules/workspaces/persistence/repositories/workspaces.repository',
    'WorkspacesRepository',
  );
  const sessions = h.get('modules/auth/business/services/session.service', 'SessionService');
  for (const kind of [
    'session revocation',
    'credential epoch',
    'account disabled',
    'membership inactive',
  ]) {
    await t.test(
      kind +
        ' committed after snapshot but before writer fence rejects all data and revision writes',
      async () => {
        const actor = await h.actor(kind.replaceAll(' ', '-') + '@example.test');
        const gate = barrier(),
          owner = kind === 'membership inactive' ? memberships : h.users;
        const method = kind === 'membership inactive' ? 'fenceAuthorization' : 'fence';
        const original = owner[method].bind(owner);
        let first = true;
        owner[method] = async (...args) => {
          if (first) {
            first = false;
            await gate.pause();
          }
          return original(...args);
        };
        let domainCalls = 0;
        const write = h.writer.run(actor.context, ['GOAL_CREATE'], async (s) => {
          domainCalls++;
          await h.connection.collection('goals').insertOne(
            {
              workspaceId: new Types.ObjectId(actor.context.workspaceId),
              title: 'Must never persist',
            },
            { session: s },
          );
        });
        // Attach rejection handler immediately, before releasing the competing transaction.
        const outcome = write.then(
          () => ({ ok: true }),
          (error) => ({ error }),
        );
        try {
          await gate.entered;
          if (kind === 'session revocation') await sessions.logout(actor.context.identity);
          if (kind === 'credential epoch')
            await h.repo.transaction(async (s) => {
              const user = await h.users.byId(actor.context.userId, s);
              await h.users.changeCredentialVersion(user, s);
            });
          if (kind === 'account disabled')
            await h.repo.transaction((s) =>
              h.users.disable(new Types.ObjectId(actor.context.userId), s),
            );
          if (kind === 'membership inactive')
            await h.repo.transaction((s) =>
              memberships.memberships.updateOne(
                { workspaceId: actor.context.workspaceId, userId: actor.context.userId },
                { $set: { status: 'INACTIVE' } },
                { session: s },
              ),
            );
        } finally {
          gate.release();
          owner[method] = original;
        }
        const result = await outcome;
        assert.equal(result.error?.getStatus(), kind === 'membership inactive' ? 403 : 401);
        assert.equal(domainCalls, 0);
        const filter = { workspaceId: new Types.ObjectId(actor.context.workspaceId) };
        assert.equal(await h.connection.collection('goals').countDocuments(filter), 0);
        assert.equal(
          await h.connection.collection('_application_control').countDocuments(filter),
          0,
        );
      },
    );
  }
  await t.test(
    'writer-first ordering completes before revocation and stale retained context cannot write again',
    async () => {
      const actor = await h.actor('writer-first@example.test'),
        gate = barrier();
      const write = h.writer.run(actor.context, ['GOAL_CREATE'], async (s) => {
        await gate.pause();
        await h.connection.collection('goals').insertOne(
          {
            workspaceId: new Types.ObjectId(actor.context.workspaceId),
            title: 'Authorized before revoke',
          },
          { session: s },
        );
      });
      await gate.entered;
      const revoke = sessions.logout(actor.context.identity);
      gate.release();
      await write;
      await revoke;
      await assert.rejects(
        h.writer.run(actor.context, ['GOAL_CREATE'], async () =>
          assert.fail('revoked context used'),
        ),
        { status: 401 },
      );
      assert.equal(
        (
          await h.connection
            .collection('_application_control')
            .findOne({ workspaceId: new Types.ObjectId(actor.context.workspaceId) })
        ).revision,
        1,
      );
    },
  );
});

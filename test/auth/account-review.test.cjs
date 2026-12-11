const test = require('node:test');
const assert = require('node:assert/strict');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { PASSWORD } = require('./helpers.cjs');
const { RECENT_AUTH } = require('../../dist-auth/auth/auth-settings');
test(
  'Review 10 account editing, eligibility and session safeguards',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    try {
      const a = await h.actor('account-a@example.test'),
        b = await h.actor('account-b@example.test');
      const call = async (actor, path, body, status = 200, options) => {
        const result = await actor.client.request(path, body, options);
        assert.equal(result.status, status, JSON.stringify(result.body));
        return result.body;
      };
      const userBefore = await h.connection
        .collection('auth_users')
        .findOne({ _id: new (require('mongoose').Types.ObjectId)(a.context.userId) });
      const credentials = await h.connection.collection('auth_identities').find({}).toArray();
      let workspace = await call(a, '/workspaces/current');
      await t.test(
        'name edits persist, trim whitespace and preserve identities, credentials and other accounts',
        async () => {
          await call(a, '/auth/profile', {
            displayName: '  Synthetic researcher  ',
            expectedDisplayName: userBefore.displayName,
          });
          assert.equal((await call(a, '/auth/me')).user.displayName, 'Synthetic researcher');
          await call(a, '/auth/workspace', { name: 'My lab', expectedName: workspace.name });
          workspace = await call(a, '/workspaces/current');
          assert.equal(workspace.name, 'My lab');
          const userAfter = await h.connection
            .collection('auth_users')
            .findOne({ _id: userBefore._id });
          for (const field of [
            'emailNormalized',
            'emailVerifiedAt',
            'status',
            'credentialVersion',
            'timezone',
          ])
            assert.deepEqual(userAfter[field], userBefore[field]);
          assert.deepEqual(
            await h.connection.collection('auth_identities').find({}).toArray(),
            credentials,
          );
          assert.notEqual((await call(b, '/auth/me')).user.displayName, 'Synthetic researcher');
          assert.notEqual((await call(b, '/workspaces/current')).name, 'My lab');
        },
      );
      await t.test(
        'invalid fields, origins, stale names and concurrent edits are rejected safely',
        async () => {
          await call(
            a,
            '/auth/profile',
            { displayName: ' ', expectedDisplayName: 'Synthetic researcher' },
            400,
          );
          await call(
            a,
            '/auth/profile',
            { displayName: 'x'.repeat(101), expectedDisplayName: 'Synthetic researcher' },
            400,
          );
          await call(a, '/auth/workspace', { name: 'x'.repeat(111), expectedName: 'My lab' }, 400);
          await call(
            a,
            '/auth/profile',
            {
              displayName: 'Another',
              expectedDisplayName: 'Synthetic researcher',
              userId: b.context.userId,
            },
            400,
          );
          await call(
            a,
            '/auth/workspace',
            { name: 'Another', expectedName: 'My lab', workspaceId: b.context.workspaceId },
            400,
          );
          await call(
            a,
            '/auth/profile',
            { displayName: 'Another', expectedDisplayName: 'Synthetic researcher' },
            403,
            { headers: { Origin: 'https://untrusted.invalid' } },
          );
          const results = await Promise.all(
            ['Research lab A', 'Research lab B'].map((name) =>
              a.client.request('/auth/workspace', { name, expectedName: 'My lab' }),
            ),
          );
          assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
          await call(
            a,
            '/auth/profile',
            { displayName: 'Stale', expectedDisplayName: userBefore.displayName },
            409,
          );
        },
      );
      await t.test(
        'authoritative initialization status protects initialized and restored workspaces',
        async () => {
          assert.equal((await call(a, '/research/initialization')).canInitialize, true);
          await call(a, '/research/initialization', {}, 201);
          assert.equal((await call(a, '/research/initialization')).canInitialize, false);
          await call(b, '/research/initialization/empty', {}, 201);
          assert.equal((await call(b, '/research/initialization')).canInitialize, true);
          const backup = await call(a, '/backup/export');
          const preview = await call(b, '/backup/preview', { backup }, 201);
          await call(
            b,
            '/backup/import',
            {
              backup,
              digest: preview.digest,
              revision: preview.revision,
              confirmation: 'REPLACE ALL DATA',
            },
            201,
          );
          assert.equal((await call(b, '/research/initialization')).state, 'restored');
          assert.equal((await call(b, '/research/initialization')).canInitialize, false);
          assert.deepEqual((await call(a, '/backup/export')).data, backup.data);
        },
      );
      await t.test(
        'session ownership, recent credentials, revocation and revoked-session name updates remain guarded',
        async () => {
          const sessions = await call(a, '/auth/sessions');
          const bSession = (await call(b, '/auth/sessions'))[0];
          await call(a, '/auth/sessions/' + bSession.id + '/revoke', {}, 404);
          h.clock.advance(RECENT_AUTH + 1);
          await call(a, '/auth/sessions/' + sessions[0].id + '/revoke', {}, 403);
          await call(a, '/auth/reauthenticate', { password: PASSWORD });
          await call(a, '/auth/sessions/' + sessions[0].id + '/revoke', {});
          await call(
            a,
            '/auth/profile',
            { displayName: 'Forbidden', expectedDisplayName: 'Synthetic researcher' },
            401,
          );
          await call(b, '/auth/me');
        },
      );
    } finally {
      await h.close();
    }
  },
);

const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, PASSWORD, register, verified, tokenFrom } = require('./helpers.cjs');
const { mockOidc } = require('./mock-oidc.cjs');
const {
  digest,
  randomToken,
} = require('../../dist-auth/modules/auth/business/services/auth-crypto');

const {
  AuthSettings,
  SESSION_IDLE,
  SESSION_ABSOLUTE,
} = require('../../dist-auth/auth/auth-settings');

const {
  PasswordService,
} = require('../../dist-auth/modules/auth/business/services/password.service');
const {
  SessionService,
} = require('../../dist-auth/modules/auth/business/services/session.service');

test('registration, verification, recovery and transaction invariants', async (t) => {
  const h = await harness({ AUTH_RATE_REGISTER_ACCOUNT: '20' });
  t.after(() => h.close());
  const a = h.client(),
    email = 'researcher@example.test';
  let token;
  await t.test(
    'strict DTO rejects invalid email, password, mismatch, extra fields and injection',
    async () => {
      await a.flow();
      const base = {
        email,
        displayName: 'Researcher',
        password: PASSWORD,
        passwordConfirmation: PASSWORD,
      };
      for (const change of [
        { email: 'bad' },
        { password: 'short', passwordConfirmation: 'short' },
        { passwordConfirmation: 'different' },
        { userId: 'attacker' },
        { email: { $ne: null } },
      ])
        assert.equal((await a.request('/auth/register', { ...base, ...change })).status, 400);
      assert.equal(await h.users.model.countDocuments(), 0);
    },
  );
  await t.test(
    'concurrent duplicate registration creates one user and one password identity',
    async () => {
      const base = {
        email,
        displayName: 'Researcher',
        password: PASSWORD,
        passwordConfirmation: PASSWORD,
      };
      const results = await Promise.all([
        a.request('/auth/register', base),
        a.request('/auth/register', base),
      ]);
      assert.ok(results.every((r) => r.status === 202));
      assert.equal(await h.users.model.countDocuments(), 1);
      assert.equal(await h.repo.identities.countDocuments(), 1);
      token = tokenFrom(h.mail.messages.at(-1));
    },
  );
  await t.test(
    'unverified login requires valid credential proof; ordinary invalid responses match',
    async () => {
      assert.equal((await a.request('/auth/login', { email, password: PASSWORD })).status, 403);
      const wrong = await a.request('/auth/login', { email, password: 'incorrect password' }),
        missing = await a.request('/auth/login', {
          email: 'unknown@example.test',
          password: 'incorrect password',
        });
      assert.equal(wrong.status, 401);
      assert.equal(missing.status, 401);
      assert.equal(wrong.body.message, missing.body.message);
      assert.equal(await h.repo.sessions.countDocuments(), 0);
    },
  );
  await t.test(
    'email scanners GET cannot verify; wrong-purpose and cross-browser proof rejected',
    async () => {
      assert.equal((await a.request('/auth/email/verify?token=' + token)).status, 404);
      const b = h.client();
      await b.flow();
      assert.equal((await b.request('/auth/email/verify', { token })).status, 403);
      assert.equal(
        (
          await a.request('/auth/password/reset', {
            token,
            password: PASSWORD,
            passwordConfirmation: PASSWORD,
          })
        ).status,
        400,
      );
    },
  );
  await t.test('resend supersedes old token; concurrent verification has one winner', async () => {
    await a.request('/auth/email/resend', { email });
    const fresh = tokenFrom(h.mail.messages.at(-1));
    assert.equal((await a.request('/auth/email/verify', { token })).status, 400);
    token = fresh;
    const results = await Promise.all([
      a.request('/auth/email/verify', { token }),
      a.request('/auth/email/verify', { token }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await a.request('/auth/email/verify', { token })).status, 400);
  });
  await t.test(
    'session fixation prevented; only digest persisted and safe profile serialized',
    async () => {
      const pre = a.jar.get('phdq_auth_flow');
      const login = await a.request('/auth/login', { email, password: PASSWORD });
      assert.equal(login.status, 200);
      const raw = a.jar.get('phdq_auth_session');
      assert.notEqual(raw, pre);
      const resolved = await h.app.get(SessionService).resolve(raw, false);
      assert.equal(Object.isFrozen(resolved.identity), true);
      assert.equal(Object.isFrozen(resolved.identity.user), true);
      assert.equal(resolved.identity.workspaceId, undefined);
      assert.equal(a.jar.has('phdq_auth_flow'), false);
      assert.equal(login.body.token, undefined);
      const persisted = await h.repo.sessions.findOne().select('+tokenHash +csrfToken').lean();
      assert.equal(persisted.tokenHash, digest(raw));
      assert.ok(!JSON.stringify(persisted).includes(raw));
      assert.doesNotMatch(
        JSON.stringify((await a.request('/auth/me')).body),
        /passwordHash|credentialVersion|authFence|tokenHash|csrfToken/,
      );
    },
  );
  await t.test('multiple devices; safe list; cross-account revocation denied', async () => {
    const b = h.client();
    await b.flow();
    assert.equal((await b.request('/auth/login', { email, password: PASSWORD })).status, 200);
    const list = await a.request('/auth/sessions');
    assert.equal(list.body.length, 2);
    assert.doesNotMatch(JSON.stringify(list.body), /token|Hash|userId|ipAddress/);
    const c = h.client();
    await verified(h, c, 'other@example.test');
    const target = (await c.request('/auth/sessions')).body[0].id;
    assert.equal((await a.request('/auth/sessions/' + target + '/revoke', {})).status, 404);
    assert.equal((await c.request('/auth/me')).status, 200);
  });
  await t.test('reset is single-use under concurrency and revokes every old session', async () => {
    const recovery = h.client();
    await recovery.flow();
    const known = await recovery.request('/auth/password/forgot', { email }),
      unknown = await recovery.request('/auth/password/forgot', { email: 'missing@example.test' });
    assert.deepEqual(known.body, unknown.body);
    const reset = tokenFrom(h.mail.messages.at(-1)),
      password = PASSWORD + ' renewed';
    assert.equal((await recovery.request('/auth/email/verify', { token: reset })).status, 400);
    const results = await Promise.all([
      recovery.request('/auth/password/reset', {
        token: reset,
        password,
        passwordConfirmation: password,
      }),
      recovery.request('/auth/password/reset', {
        token: reset,
        password,
        passwordConfirmation: password,
      }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await a.request('/auth/me')).status, 401);
    assert.equal(
      (await recovery.request('/auth/login', { email, password: PASSWORD })).status,
      401,
    );
    assert.equal((await recovery.request('/auth/login', { email, password })).status, 200);
    assert.equal(
      (
        await recovery.request('/auth/password/reset', {
          token: reset,
          password,
          passwordConfirmation: password,
        })
      ).status,
      403,
    );
  });
  await t.test(
    'delivery failure has resend recovery without duplicate account creation',
    async () => {
      const c = h.client();
      await c.flow();
      h.mail.fail = true;
      assert.equal(
        (
          await c.request('/auth/register', {
            email: 'mail-fail@example.test',
            displayName: 'Recovery',
            password: PASSWORD,
            passwordConfirmation: PASSWORD,
          })
        ).status,
        202,
      );
      h.mail.fail = false;
      assert.equal(
        (await c.request('/auth/email/resend', { email: 'mail-fail@example.test' })).status,
        202,
      );
      assert.equal(
        (await c.request('/auth/email/verify', { token: tokenFrom(h.mail.messages.at(-1)) }))
          .status,
        200,
      );
    },
  );
  await t.test(
    'only approved runtime collections exist; no research records/revision are seeded; indexes enforce uniqueness',
    async () => {
      const collections = (await h.repo.connection.db.listCollections().toArray()).map(
        (c) => c.name,
      );
      assert.deepEqual(
        collections.sort(),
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
      const indexes = await h.users.model.collection.indexes();
      assert.ok(indexes.some((i) => i.name === 'auth_email_unique' && i.unique));
      const tokens = await h.repo.tokens.collection.indexes();
      assert.ok(tokens.some((i) => i.expireAfterSeconds === 0));
    },
  );
});

test('expiry, revocation, reset/login race and runtime protections', async (t) => {
  const h = await harness();
  t.after(() => h.close());
  const a = h.client();
  await verified(h, a, 'session@example.test');
  await t.test(
    'strict origin, content type, CSRF, body bound and untrusted identity headers',
    async () => {
      assert.equal(
        (await a.request('/auth/logout', {}, { headers: { Origin: 'http://evil.test' } })).status,
        403,
      );
      assert.equal(
        (await a.request('/auth/logout', {}, { headers: { 'Content-Type': 'text/plain' } })).status,
        403,
      );
      assert.equal(
        (await a.request('/auth/logout', {}, { headers: { 'X-CSRF-Token': randomToken() } }))
          .status,
        403,
      );
      assert.equal((await a.request('/auth/logout', 'x'.repeat(9000))).status, 413);
      const empty = h.client();
      assert.equal(
        (
          await empty.request('/auth/me', undefined, {
            headers: {
              'X-User-Id': (await h.users.byEmail('session@example.test'))._id.toString(),
            },
          })
        ).status,
        401,
      );
    },
  );
  await t.test('research routes require authentication and Google defaults disabled', async () => {
    for (const path of [
      '/weekly-plans',
      '/goals',
      '/roadmap',
      '/backup/export',
      '/research-skills',
      '/focus-sessions',
    ])
      assert.equal((await h.client().request(path)).status, 401);
    const b = h.client();
    await b.flow();
    assert.equal((await b.request('/auth/google/start', {})).status, 503);
  });
  await t.test('bounded touch slides idle and never exceeds absolute expiration', async () => {
    const raw = a.jar.get('phdq_auth_session'),
      initial = await h.repo.sessionByHash(digest(raw));
    h.clock.advance(16 * 60000);
    assert.equal((await a.request('/auth/me')).status, 200);
    const touched = await h.repo.sessionByHash(digest(raw));
    assert.ok(touched.lastActivityAt > initial.lastActivityAt);
    assert.equal(touched.absoluteExpiresAt.getTime(), initial.absoluteExpiresAt.getTime());
    const same = touched.updatedAt;
    await a.request('/auth/me');
    assert.equal((await h.repo.sessionByHash(digest(raw))).updatedAt.getTime(), same.getTime());
    await h.repo.sessions.updateOne(
      { _id: initial._id },
      { $set: { idleExpiresAt: new Date(h.clock.now().getTime() - 1) } },
    );
    assert.equal((await a.request('/auth/me')).status, 401);
    await h.repo.touch(initial, 0, SESSION_IDLE);
    assert.equal(
      (await h.repo.sessions.findById(initial._id).lean()).idleExpiresAt.getTime() <
        h.clock.now().getTime(),
      true,
    );
  });
  await t.test('absolute timeout enforced even if idle field is still future', async () => {
    const b = h.client();
    await b.flow();
    await b.request('/auth/login', { email: 'session@example.test', password: PASSWORD });
    const raw = b.jar.get('phdq_auth_session'),
      row = await h.repo.sessionByHash(digest(raw));
    h.clock.advance(SESSION_ABSOLUTE + 1000);
    await h.repo.sessions.updateOne(
      { _id: row._id },
      { $set: { idleExpiresAt: new Date(h.clock.now().getTime() + SESSION_IDLE) } },
    );
    assert.equal((await b.request('/auth/me')).status, 401);
  });
  await t.test('expired verification/reset rejected without waiting for TTL', async () => {
    const b = h.client(),
      token = await register(h, b, 'expired@example.test');
    h.clock.advance(86400001);
    await b.flow();
    assert.equal((await b.request('/auth/email/verify', { token })).status, 400);
    await b.request('/auth/password/forgot', { email: 'expired@example.test' });
    const reset = tokenFrom(h.mail.messages.at(-1));
    h.clock.advance(1800001);
    await b.flow();
    assert.equal(
      (
        await b.request('/auth/password/reset', {
          token: reset,
          password: PASSWORD,
          passwordConfirmation: PASSWORD,
        })
      ).status,
      400,
    );
    assert.ok(await h.repo.tokens.exists({ tokenHash: digest(reset) }));
  });
  await t.test('login proof captured before reset cannot issue session afterward', async () => {
    const b = h.client();
    await verified(h, b, 'race@example.test');
    const recovery = h.client();
    await recovery.flow();
    await recovery.request('/auth/password/forgot', { email: 'race@example.test' });
    const token = tokenFrom(h.mail.messages.at(-1));
    const passwords = h.app.get(PasswordService),
      original = passwords.verify.bind(passwords);
    let entered, release;
    const ready = new Promise((r) => (entered = r)),
      gate = new Promise((r) => (release = r));
    passwords.verify = async (...args) => {
      const valid = await original(...args);
      entered();
      await gate;
      return valid;
    };
    const pending = b
      .flow()
      .then(() => b.request('/auth/login', { email: 'race@example.test', password: PASSWORD }));
    await ready;
    assert.equal(
      (
        await recovery.request('/auth/password/reset', {
          token,
          password: PASSWORD + ' changed',
          passwordConfirmation: PASSWORD + ' changed',
        })
      ).status,
      200,
    );
    release();
    assert.equal((await pending).status, 401);
    passwords.verify = original;
  });
  await t.test('disabled accounts invalidate existing sessions and deny new ones', async () => {
    const b = h.client();
    await verified(h, b, 'disabled@example.test');
    const user = await h.users.byEmail('disabled@example.test');
    await h.repo.transaction((tx) => h.users.disable(user._id, tx));
    assert.equal((await b.request('/auth/me')).status, 401);
    await b.flow();
    assert.equal(
      (await b.request('/auth/login', { email: 'disabled@example.test', password: PASSWORD }))
        .status,
      401,
    );
  });
  await t.test('current/all logout, individual revoke and idempotent logout retry', async () => {
    const b = h.client();
    await verified(h, b, 'logout@example.test');
    const c = h.client();
    await c.flow();
    await c.request('/auth/login', { email: 'logout@example.test', password: PASSWORD });
    const target = (await b.request('/auth/sessions')).body.find((s) => !s.current).id;
    assert.equal((await b.request('/auth/sessions/' + target + '/revoke', {})).status, 200);
    assert.equal((await c.request('/auth/me')).status, 401);
    assert.equal((await b.request('/auth/logout', {})).status, 200);
    await b.flow();
    assert.equal((await b.request('/auth/logout', {})).status, 200);
    await b.flow();
    await b.request('/auth/login', { email: 'logout@example.test', password: PASSWORD });
    await c.flow();
    await c.request('/auth/login', { email: 'logout@example.test', password: PASSWORD });
    assert.equal((await b.request('/auth/logout-all', {})).status, 200);
    assert.equal((await c.request('/auth/me')).status, 401);
  });
  await t.test(
    'recent authentication required and password reauthentication restores it',
    async () => {
      const b = h.client();
      await verified(h, b, 'recent@example.test');
      h.clock.advance(6 * 60000);
      assert.equal((await b.request('/auth/logout-all', {})).status, 403);
      assert.equal((await b.request('/auth/reauthenticate', { password: PASSWORD })).status, 200);
      assert.equal((await b.request('/auth/logout-all', {})).status, 200);
    },
  );
});

test('distributed Mongo rate buckets ignore spoofed forwarding headers', async (t) => {
  const h = await harness({ AUTH_RATE_LOGIN_IP: '2', AUTH_RATE_RESEND_ACCOUNT: '1' });
  t.after(() => h.close());
  const a = h.client();
  await a.flow();
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await a.request(
          '/auth/login',
          { email: 'unknown@example.test', password: PASSWORD },
          { headers: { 'X-Forwarded-For': '192.0.2.' + i } },
        )
      ).status,
      401,
    );
  assert.equal(
    (
      await a.request(
        '/auth/login',
        { email: 'different@example.test', password: PASSWORD },
        { headers: { 'X-Forwarded-For': '192.0.2.99' } },
      )
    ).status,
    429,
  );
  assert.equal(
    (await a.request('/auth/email/resend', { email: 'unknown@example.test' })).status,
    202,
  );
  assert.equal(
    (await a.request('/auth/email/resend', { email: 'unknown@example.test' })).status,
    429,
  );
  const {
    AuthRateLimit,
  } = require('../../dist-auth/modules/auth/business/services/rate-limit.service');
  const second = new AuthRateLimit(h.repo, h.app.get(AuthSettings), h.clock, { record() {} });
  await assert.rejects(
    () => second.check('login', '127.0.0.1', 'different@example.test'),
    (error) => error.getStatus() === 429,
  );
});

test('actual OIDC code, PKCE, JWT/JWKS validation and explicit linking', async (t) => {
  const provider = await mockOidc();
  t.after(() => provider.close());
  const h = await harness({
    AUTH_GOOGLE_CLIENT_ID: 'mock-client',
    AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
    AUTH_OIDC_TEST_ISSUER: provider.issuer,
  });
  t.after(() => h.close());
  const start = async (client, claims = {}, bad = false, link = false) => {
    if (!link) await client.flow();
    const result = await client.request(
      link ? '/auth/identities/google/link' : '/auth/google/start',
      {},
    );
    assert.equal(result.status, 200);
    return provider.authorize(result.body.authorizationUrl, claims, bad);
  };
  const callback = (client, query) => client.request('/auth/google/callback?' + query);
  await t.test(
    'new verified Google account, existing stable subject and no provider tokens stored',
    async () => {
      const a = h.client();
      let query = await start(a);
      assert.equal((await callback(a, query)).status, 200);
      assert.equal((await a.request('/auth/me')).body.user.email, 'google@gmail.com');

      const b = h.client();
      await b.flow();
      query = await start(b, { email: 'changed@gmail.com' });
      assert.equal((await callback(b, query)).status, 200);
      assert.equal(await h.users.model.countDocuments(), 1);
      assert.doesNotMatch(
        JSON.stringify(await h.repo.identities.find().lean()),
        /access_token|refresh_token/,
      );
    },
  );
  await t.test('state, browser binding, replay and concurrent callbacks', async () => {
    const a = h.client(),
      query = await start(a, { sub: 'concurrency', email: 'concurrent@gmail.com' });
    const wrong = new URLSearchParams(query);
    wrong.set('state', randomToken());
    assert.equal((await callback(a, wrong)).status, 400);
    const b = h.client();
    await b.flow();
    assert.equal((await callback(b, query)).status, 400);
    const results = await Promise.all([callback(a, query), callback(a, query)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await callback(a, query)).status, 400);
  });
  await t.test(
    'invalid nonce, issuer, audience, signature and expiry are rejected by real client',
    async () => {
      for (const [claims, bad] of [
        [{ nonce: 'wrong' }, false],
        [{ iss: 'https://evil.test' }, false],
        [{ aud: 'wrong-client' }, false],
        [{}, true],
        [{ exp: Math.floor(Date.now() / 1000) - 3600 }, false],
      ]) {
        const a = h.client(),
          query = await start(a, claims, bad);
        assert.equal((await callback(a, query)).status, 400);
        assert.equal((await a.request('/auth/me')).status, 401);
      }
    },
  );
  await t.test('OAuth expiry, cancellation and unsafe redirect rejection', async () => {
    const a = h.client(),
      query = await start(a);
    h.clock.advance(600001);
    assert.equal((await callback(a, query)).status, 400);
    await a.flow();
    assert.equal(
      (await a.request('/auth/google/start', { returnPath: 'https://evil.test' })).status,
      400,
    );
    const cancelled = await start(a);
    cancelled.delete('code');
    cancelled.set('error', 'access_denied');
    assert.equal((await callback(a, cancelled)).status, 400);
  });
  await t.test(
    'matching email cannot merge; recent authenticated explicit linking succeeds',
    async () => {
      const a = h.client();
      await verified(h, a, 'collision@example.test');
      const outsider = h.client();
      const query = await start(outsider, {
        sub: 'collision-subject',
        email: 'collision@example.test',
      });
      assert.equal((await callback(outsider, query)).status, 409);
      const linked = await start(
        a,
        { sub: 'collision-subject', email: 'collision@example.test' },
        false,
        true,
      );
      assert.equal((await callback(a, linked)).body.linked, true);
      const login = h.client(),
        proof = await start(login, { sub: 'collision-subject', email: 'collision@example.test' });
      assert.equal((await callback(login, proof)).status, 200);
      assert.equal((await login.request('/auth/me')).body.user.email, 'collision@example.test');
    },
  );
  await t.test(
    'identity belonging to another user cannot transfer; linking bound to initiating session',
    async () => {
      const a = h.client();
      await verified(h, a, 'link-other@example.test');
      const query = await start(
        a,
        { sub: 'collision-subject', email: 'collision@example.test' },
        false,
        true,
      );
      assert.equal((await callback(a, query)).status, 409);
      const another = await start(
        a,
        { sub: 'session-bound', email: 'bound@gmail.com' },
        false,
        true,
      );
      a.jar.delete('phdq_auth_session');
      assert.equal((await callback(a, another)).status, 400);
      assert.equal(await h.repo.identities.countDocuments({ subject: 'session-bound' }), 0);
    },
  );
  await t.test(
    'third-party Google email requires local verification; recovery never creates password',
    async () => {
      const a = h.client(),
        query = await start(a, {
          sub: 'external-email',
          email: 'google-only@external.test',
          email_verified: true,
        });
      assert.equal((await callback(a, query)).body.verificationRequired, true);
      const token = tokenFrom(h.mail.messages.at(-1));
      assert.equal((await a.request('/auth/me')).status, 401);
      const count = h.mail.messages.length;
      assert.equal(
        (await a.request('/auth/password/forgot', { email: 'google-only@external.test' })).status,
        202,
      );
      assert.equal(h.mail.messages.length, count);
      assert.equal((await a.request('/auth/email/verify', { token })).status, 200);
      const fresh = await start(a, { sub: 'external-email', email: 'google-only@external.test' });
      assert.equal((await callback(a, fresh)).status, 200);
      const user = await h.users.byEmail('google-only@external.test');
      assert.equal(
        await h.repo.identities.countDocuments({ userId: user._id, provider: 'password' }),
        0,
      );
    },
  );
  // A filtered run may intentionally execute only the collision/linking subtest.
  assert.ok(provider.exchangeCount > 0, 'Mock must exercise token exchange and JWKS validation');
});

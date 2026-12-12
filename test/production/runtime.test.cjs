const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { validateAuthEnvironment, AuthSettings } = require('../../dist-auth/auth/auth-settings');
const { productionEnvironment } = require('../../scripts/start-production.cjs');
const { localEnvironment } = require('../../scripts/start-auth.cjs');
const {
  productionTransport,
  authenticationClientIp,
} = require('../../dist-auth/auth/production-transport');
const { ensureProductionBoundary } = require('../../dist-auth/auth/production-boundary');
const { registrationAllowed } = require('../../dist-auth/auth/registration-policy');
const { AuthCookies } = require('../../dist-auth/modules/auth/api/services/auth-cookies');
const { AuthService } = require('../../dist-auth/modules/auth/business/services/auth.service');
const {
  createEmailDelivery,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
function environment() {
  return {
    NODE_ENV: 'production',
    APP_RUNTIME_MODE: 'auth-production',
    PORT: '10000',
    AUTH_MONGODB_URI:
      'mongodb+srv://synthetic:fixture-password@fixture.mongodb.net/phd_quest_auth_production?retryWrites=true&w=majority',
    AUTH_PUBLIC_ORIGIN: 'https://fixture.pages.dev',
    AUTH_ALLOWED_ORIGINS: 'https://fixture.pages.dev',
    AUTH_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    AUTH_RATE_KEY: randomBytes(32).toString('hex'),
    AUTH_PROXY_SECRET: randomBytes(32).toString('hex'),
    AUTH_DATABASE_ID: randomUUID(),
    AUTH_EMAIL_PROVIDER: 'resend',
    AUTH_EMAIL_FROM: 'accounts@example.test',
    AUTH_RESEND_API_KEY: 'synthetic-provider-key-only',
    AUTH_REGISTRATION_MODE: 'allowlist',
    AUTH_BETA_EMAILS: 'reader@example.test',
  };
}
test('explicit production mode, Render port, HTTPS and Atlas; local launcher refuses production', () => {
  const env = environment(),
    cfg = productionEnvironment(env);
  assert.equal(cfg.mode, 'auth-production');
  assert.equal(cfg.port, 10000);
  assert.equal(cfg.secureCookies, true);
  assert.equal(cfg.database, 'phd_quest_auth_production');
  assert.equal(cfg.google, null);
  assert.throws(() => localEnvironment(env));
  const rejected = [
    { NODE_ENV: 'development' },
    { APP_RUNTIME_MODE: 'auth-dev' },
    { AUTH_PORT: '3000' },
    { PORT: '3000' },
    { AUTH_PUBLIC_ORIGIN: 'http://fixture.pages.dev' },
    { AUTH_PUBLIC_ORIGIN: 'https://preview.fixture.pages.dev' },
    { AUTH_ALLOWED_ORIGINS: 'https://fixture.pages.dev,https://other.pages.dev' },
    {
      AUTH_MONGODB_URI: env.AUTH_MONGODB_URI.replace(
        'phd_quest_auth_production',
        'phd_quest_auth_dev',
      ),
    },
    { AUTH_MONGODB_URI: env.AUTH_MONGODB_URI + '&tls=false' },
    { AUTH_MONGODB_URI: env.AUTH_MONGODB_URI.replace('fixture.mongodb.net', 'localhost') },
    { AUTH_OIDC_TEST_ISSUER: 'http://localhost:9999' },
    { AUTH_TEST_OWNER: randomUUID() },
    { AUTH_PROXY_SECRET: env.AUTH_RATE_KEY },
    { AUTH_DATABASE_ID: '' },
    { AUTH_REGISTRATION_MODE: 'unknown' },
    { AUTH_BETA_EMAILS: 'reader@example.test,READER@example.test' },
    { AUTH_EMAIL_PROVIDER: 'mailpit' },
    {
      AUTH_GOOGLE_CLIENT_ID: 'synthetic',
      AUTH_GOOGLE_CLIENT_SECRET: 'fixture',
      AUTH_GOOGLE_REDIRECT_URI: 'https://other.pages.dev/api/auth/google/callback',
    },
  ];
  for (const change of rejected)
    assert.throws(
      () => validateAuthEnvironment({ ...env, ...change }),
      JSON.stringify(Object.keys(change)),
    );
});
test('open admission is explicit, has no allowlist and requires unrestricted production delivery', async () => {
  const env = { ...environment(), AUTH_REGISTRATION_MODE: 'open' };
  delete env.AUTH_BETA_EMAILS;
  const cfg = validateAuthEnvironment(env);
  assert.equal(cfg.production.registration, 'open');
  assert.deepEqual(cfg.production.betaEmails, []);
  assert.equal(registrationAllowed(cfg, 'new-researcher@example.test'), true);
  assert.equal(registrationAllowed(cfg, 'another@example.test'), true);
  assert.equal(cfg.secureCookies, true);
  for (const patch of [
    { AUTH_REGISTRATION_MODE: undefined },
    { AUTH_REGISTRATION_MODE: 'OPEN' },
    { AUTH_REGISTRATION_MODE: 'allowlist' },
    { AUTH_BETA_EMAILS: 'stale@example.test' },
    { AUTH_RESEND_TEST_RECIPIENT: 'one@example.test' },
    { AUTH_EMAIL_FROM: 'onboarding@resend.dev' },
  ])
    assert.throws(() => validateAuthEnvironment({ ...env, ...patch }));
  const destinations = [];
  const delivery = createEmailDelivery(new AuthSettings(cfg), async (_url, options) => {
    destinations.push(JSON.parse(options.body).to);
    return new Response(null, { status: 200 });
  });
  for (const to of ['first@example.test', 'second@example.test'])
    await delivery.send({ to, subject: 'Synthetic', html: '<p>Synthetic</p>', text: 'Synthetic' });
  assert.equal(
    destinations.length,
    2,
    'verified sender configuration has no recipient restriction',
  );
});

test('open signup reaches existing verification flow without issuing a session or weakening Google identity rules', async () => {
  const cfg = validateAuthEnvironment({
    ...environment(),
    AUTH_REGISTRATION_MODE: 'open',
    AUTH_BETA_EMAILS: '',
  });
  const {
    googleProfile,
  } = require('../../dist-auth/modules/auth/business/services/google.service');
  const {
    UserStatus,
  } = require('../../dist-auth/modules/users/persistence/enums/user-status.enum');
  const { TokenPurpose } = require('../../dist-auth/modules/auth/persistence/enums/auth.enums');
  const row = {
    _id: 'synthetic',
    email: 'new@example.test',
    displayName: 'Researcher',
    status: UserStatus.Unverified,
    emailVerifiedAt: null,
  };
  let sent = 0,
    issued = 0,
    created = 0;
  const service = new AuthService(
    {
      byEmail: async () => (created ? row : null),
      create: async () => {
        created++;
        return row;
      },
    },
    {
      transaction: async (work) => work({}),
      createIdentity: async () => {},
      identity: async () => ({ passwordHash: 'synthetic-hash' }),
    },
    { hash: async () => 'synthetic-hash', verify: async () => true },
    {
      issue: async () => {
        issued++;
      },
    },
    {
      action: async (_user, purpose) => {
        assert.equal(purpose, TokenPurpose.Verification);
        return 'synthetic-token';
      },
    },
    {
      send: async () => {
        sent++;
      },
    },
    {},
    {},
    {},
    new AuthSettings(cfg),
    {
      count: async () => {},
      registrationAttempt: async () => {},
      prepareAdmission: async () => {},
      logCommitted: () => {},
      admit: async () => {},
      hash: async (work) => work(),
    },
    { checkAvailability: async () => {} },
  );
  const input = {
    email: row.email,
    displayName: row.displayName,
    password: 'a synthetic passphrase',
    passwordConfirmation: 'a synthetic passphrase',
  };
  await service.register(input, 'synthetic-browser');
  await service.register(input, 'synthetic-browser');
  assert.equal(created, 1, 'existing accounts are not duplicated');
  assert.equal(sent, 1);
  assert.equal(issued, 0, 'open admission does not authenticate an unverified account');
  await assert.rejects(
    () => service.login(row.email, input.password),
    (error) => error.getResponse().code === 'VERIFICATION_REQUIRED',
  );
  assert.equal(
    googleProfile({
      sub: 'synthetic',
      email: 'researcher@example.test',
      hd: 'example.test',
      email_verified: true,
    }).verified,
    true,
  );
  assert.equal(
    googleProfile({ sub: 'synthetic', email: 'researcher@example.test', email_verified: false })
      .verified,
    false,
  );
  assert.deepEqual(cfg.rateLimits.register, { ip: 10, account: 3, windowMs: 3600000 });
});

test('persisted open admission requires verification; closed mode stops signup but preserves existing login', async () => {
  const { harness, PASSWORD, tokenFrom } = require('../auth/helpers.cjs');
  const h = await harness();
  try {
    // Exercise the real production admission policy with local test transport and memory mail.
    // Production HTTPS/proxy/provider validation is covered separately; no live provider is used.
    const cfg = validateAuthEnvironment({
      ...environment(),
      AUTH_REGISTRATION_MODE: 'open',
      AUTH_BETA_EMAILS: '',
    });
    h.app.get(AuthService).settings = new AuthSettings(cfg);
    const clients = [h.client(), h.client()];
    for (const [i, client] of clients.entries()) {
      await client.flow();
      const email = 'open-' + i + '@example.test';
      assert.equal(
        (
          await client.request('/auth/register', {
            email,
            displayName: 'Open researcher',
            password: PASSWORD,
            passwordConfirmation: PASSWORD,
          })
        ).status,
        202,
      );
      const token = tokenFrom(h.mail.messages.at(-1));
      assert.equal(
        (await client.request('/auth/login', { email, password: PASSWORD })).status,
        403,
      );
      assert.equal((await client.request('/auth/email/verify', { token })).status, 200);
      assert.equal(
        (await client.request('/auth/login', { email, password: PASSWORD })).status,
        200,
      );
      assert.equal((await client.request('/workspaces/current')).status, 200);
    }
    assert.equal(h.mail.messages.length, 2);
    assert.equal(await h.users.model.countDocuments(), 2);
    cfg.production.registration = 'closed';
    const blocked = h.client();
    await blocked.flow();
    assert.equal(
      (
        await blocked.request('/auth/register', {
          email: 'blocked@example.test',
          displayName: 'Blocked',
          password: PASSWORD,
          passwordConfirmation: PASSWORD,
        })
      ).status,
      202,
    );
    assert.equal(await h.users.model.countDocuments(), 2);
    assert.equal(h.mail.messages.length, 2);
    assert.equal(
      (await blocked.request('/auth/login', { email: 'open-0@example.test', password: PASSWORD }))
        .status,
      200,
    );
  } finally {
    await h.close();
  }
});

test('production cookies are host-only Secure HttpOnly SameSite=Lax', () => {
  const cookies = new AuthCookies(new AuthSettings(validateAuthEnvironment(environment())));
  let header;
  cookies.set(
    {
      append: (_, value) => {
        header = value;
      },
    },
    'session',
    'synthetic-token',
    new Date(Date.now() + 10000),
  );
  assert.match(header, /^__Host-phdq_auth_session=/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /Secure/);
  assert.match(header, /SameSite=Lax/);
  assert.match(header, /Path=\//);
  assert.doesNotMatch(header, /Domain=/i);
});
test('only the authenticated edge envelope supplies production client IP; direct health remains available', () => {
  const cfg = validateAuthEnvironment(environment()),
    middleware = productionTransport(cfg);
  const headers = {
    'x-phdq-proxy-secret': cfg.production.proxySecret,
    'x-phdq-forwarded-proto': 'https',
    'x-phdq-forwarded-host': 'fixture.pages.dev',
    'x-phdq-client-ip': '2001:db8::1',
  };
  const invoke = (patch = {}) => {
    let next = false,
      status = 200;
    const req = {
      method: 'GET',
      path: '/api/auth/me',
      socket: { remoteAddress: '127.0.0.1' },
      headers,
      ...patch,
    };
    middleware(
      req,
      {
        setHeader() {},
        status(value) {
          status = value;
          return this;
        },
        json() {},
      },
      () => {
        next = true;
      },
    );
    return { next, status, req };
  };
  assert.equal(invoke().next, true);
  assert.equal(authenticationClientIp(invoke().req, cfg), '2001:db8::1');
  assert.equal(invoke({ headers: { 'x-forwarded-for': '1.2.3.4' } }).status, 403);
  assert.equal(invoke({ headers: { ...headers, 'x-phdq-proxy-secret': 'wrong' } }).status, 403);
  assert.equal(invoke({ headers: { ...headers, 'x-phdq-forwarded-proto': 'http' } }).status, 403);
  assert.equal(invoke({ headers: { ...headers, 'x-phdq-client-ip': 'forged' } }).status, 403);
  assert.equal(invoke({ path: '/api/health', headers: {} }).next, true);
  assert.equal(invoke({ path: '/api/health', method: 'POST', headers: {} }).status, 403);
});
test('beta restrictions precede password account creation and preserve generic responses; local behavior unchanged', async () => {
  const cfg = validateAuthEnvironment(environment());
  assert.equal(registrationAllowed(cfg, 'READER@example.test'), true);
  assert.equal(registrationAllowed(cfg, 'other@example.test'), false);
  assert.equal(
    registrationAllowed(
      { ...cfg, production: { ...cfg.production, registration: 'closed' } },
      'reader@example.test',
    ),
    false,
  );
  assert.equal(registrationAllowed({ mode: 'auth-dev' }, 'other@example.test'), true);
  let writes = 0;
  const service = new AuthService(
    {},
    {
      transaction() {
        writes++;
      },
    },
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    new AuthSettings(cfg),
    {
      count: async () => {},
      registrationAttempt: async () => {},
      prepareAdmission: async () => {},
      logCommitted: () => {},
      admit: async () => {},
      hash: async (work) => work(),
    },
    { checkAvailability: async () => {} },
  );
  const result = await service.register(
    {
      email: 'other@example.test',
      password: 'a synthetic passphrase',
      passwordConfirmation: 'a synthetic passphrase',
    },
    'synthetic-browser',
  );
  assert.equal(writes, 0);
  assert.match(result.message, /If eligible/);
});
test('production Resend restricts the test sender to one beta recipient; verified sender supports beta list', async () => {
  const env = environment();
  assert.throws(() =>
    validateAuthEnvironment({ ...env, AUTH_EMAIL_FROM: 'onboarding@resend.dev' }),
  );
  const cfg = validateAuthEnvironment({
    ...env,
    AUTH_EMAIL_FROM: 'onboarding@resend.dev',
    AUTH_RESEND_TEST_RECIPIENT: 'reader@example.test',
  });
  let calls = 0;
  const delivery = createEmailDelivery(new AuthSettings(cfg), async () => {
    calls++;
    return new Response(null, { status: 200 });
  });
  await delivery.send({
    to: 'reader@example.test',
    subject: 'Fixture',
    text: 'Fixture',
    html: 'Fixture',
  });
  await assert.rejects(() =>
    delivery.send({
      to: 'other@example.test',
      subject: 'Fixture',
      text: 'Fixture',
      html: 'Fixture',
    }),
  );
  assert.equal(calls, 1);
});
test('concurrent first startup accepts only the same production marker identity', async () => {
  const cfg = validateAuthEnvironment(environment());
  let marker = null;
  const db = database(cfg);
  db.db.collection = () => ({
    findOne: async () => marker,
    countDocuments: async (query) => {
      assert.equal(query._id.$ne, 'auth-production');
      marker = {
        _id: 'auth-production',
        application: 'phd-quest-auth',
        version: 1,
        databaseId: cfg.production.databaseId,
      };
      return 0;
    },
    insertOne: async () => {
      throw Object.assign(new Error('Synthetic concurrent insert'), { code: 11000 });
    },
  });
  await ensureProductionBoundary(db, cfg);
});
function database(
  cfg,
  names = [],
  initial = null,
  topology = {
    setName: 'atlas-fixture',
    isWritablePrimary: true,
    logicalSessionTimeoutMinutes: 30,
  },
) {
  let marker = initial,
    writes = 0;
  const collection = {
    findOne: async () => marker,
    countDocuments: async () => (marker ? 1 : 0),
    insertOne: async (row) => {
      marker = row;
      writes++;
    },
  };
  return {
    name: cfg.database,
    db: {
      admin: () => ({ command: async () => topology }),
      listCollections: () => ({ toArray: async () => names.map((name) => ({ name })) }),
      collection: () => collection,
    },
    writes: () => writes,
  };
}
test('production marker allows empty infrastructure setup and redeploy; refuses local, unmarked, foreign and nontransactional stores', async () => {
  const cfg = validateAuthEnvironment(environment()),
    db = database(cfg);
  await ensureProductionBoundary(db, cfg);
  await ensureProductionBoundary(db, cfg);
  assert.equal(db.writes(), 1);
  for (const names of [['_auth_development'], ['_test_owner'], ['weekly_plans']]) {
    const bad = database(cfg, names);
    await assert.rejects(() => ensureProductionBoundary(bad, cfg));
    assert.equal(bad.writes(), 0);
  }
  await assert.rejects(() => ensureProductionBoundary(database(cfg, [], null, {}), cfg));
  await assert.rejects(() =>
    ensureProductionBoundary(
      database(cfg, ['_auth_production'], {
        _id: 'auth-production',
        application: 'phd-quest-auth',
        version: 1,
        databaseId: randomUUID(),
      }),
      cfg,
    ),
  );
  await assert.rejects(() => ensureProductionBoundary({ ...db, name: 'phd_quest_auth_dev' }, cfg));
});

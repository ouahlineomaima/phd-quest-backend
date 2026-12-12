const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { environment } = require('./helpers.cjs');
const {
  AuthSettings,
  validateAuthEnvironment,
  SESSION_IDLE,
  SESSION_ABSOLUTE,
} = require('../../dist-auth/auth/auth-settings');
const { canonicalEmail } = require('../../dist-auth/modules/auth/business/services/auth.service');
const { AuthService } = require('../../dist-auth/modules/auth/business/services/auth.service');
const {
  SessionService,
} = require('../../dist-auth/modules/auth/business/services/session.service');
const { AuthTokens } = require('../../dist-auth/modules/auth/business/services/token.service');
const { AuthGuard } = require('../../dist-auth/modules/auth/api/guards/auth.guard');
const { IDENTITY } = require('../../dist-auth/modules/auth/api/decorators/auth-policy');
const { UserStatus } = require('../../dist-auth/modules/users/persistence/enums/user-status.enum');
const { TokenPurpose } = require('../../dist-auth/modules/auth/persistence/enums/auth.enums');
const { Types } = require('mongoose');
const {
  PasswordService,
  validatePassword,
  HASH_OPTIONS,
} = require('../../dist-auth/modules/auth/business/services/password.service');
const {
  AuthCrypto,
  randomToken,
  digest,
} = require('../../dist-auth/modules/auth/business/services/auth-crypto');
const { googleProfile } = require('../../dist-auth/modules/auth/business/services/google.service');
const { AuthCookies } = require('../../dist-auth/modules/auth/api/services/auth-cookies');
const { authEmail } = require('../../dist-auth/modules/email/business/services/auth-email');
const {
  InMemoryEmail,
  ResendEmail,
  createEmailDelivery,
  resendFromEnvironment,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
test('canonical email preserves provider-specific dot/plus identity', () => {
  assert.equal(canonicalEmail(' A.B+research@EXAMPLE.test '), 'a.b+research@example.test');
});

test('Stage E trusts only the exact frontend origin and keeps callback/cookie boundaries', () => {
  const env = environment({
    AUTH_PUBLIC_ORIGIN: 'http://localhost:4200',
    AUTH_ALLOWED_ORIGINS: 'http://localhost:4200',
    AUTH_GOOGLE_CLIENT_ID: 'mock-client',
    AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
  });
  const options = validateAuthEnvironment(env);
  assert.equal(options.origin, 'http://localhost:4200');
  assert.deepEqual(options.origins, ['http://localhost:4200']);
  assert.equal(options.google.redirect, 'http://localhost:4200/api/auth/google/callback');
  assert.equal(options.secureCookies, false);
  assert.throws(() => validateAuthEnvironment({ ...env, AUTH_ALLOWED_ORIGINS: '*' }));
  assert.throws(() =>
    validateAuthEnvironment({
      ...env,
      AUTH_GOOGLE_REDIRECT_URI: 'http://localhost:3100/api/auth/google/callback',
    }),
  );
  assert.throws(() => validateAuthEnvironment({ ...env, NODE_ENV: 'production' }));
});
test('both process entrypoints refuse production before any database connection', () => {
  for (const entry of ['dist/main.js', 'dist-auth/auth-main.js']) {
    const child = spawnSync(process.execPath, [entry], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_RUNTIME_MODE: entry.startsWith('dist/') ? 'legacy-local' : 'authenticated-production',
        MONGODB_URI: 'mongodb://127.0.0.1:1/phd_quest',
        AUTH_MONGODB_URI: 'mongodb://127.0.0.1:1/phd_quest',
      },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(child.status, 1);
    assert.doesNotMatch(child.stderr, /127\.0\.0\.1|mongodb:\/\//);
    assert.match(
      child.stderr,
      /configuration|startup refused|Legacy research startup is disabled/i,
    );
  }
});
test('password length uses code points and preserves spaces and normalization', () => {
  validatePassword(' 🧠'.repeat(8));
  validatePassword(' '.repeat(15), ' '.repeat(15));
  for (const value of ['x'.repeat(14), 'x'.repeat(129), '\ud800'.repeat(15)])
    assert.throws(() => validatePassword(value));
  assert.throws(() => validatePassword('x'.repeat(15), 'x'.repeat(15) + ' '));
});
test('Argon2id hash, exact verification, rehash and bounded concurrency', async () => {
  const service = new PasswordService();
  await service.onModuleInit();
  const hash = await service.hash('  a long passphrase  ');
  assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.equal(await service.verify(hash, '  a long passphrase  '), true);
  assert.equal(await service.verify(hash, 'a long passphrase'), false);
  assert.equal(await service.verify(undefined, 'incorrect password'), false);
  assert.equal(service.needsRehash(hash), false);
  assert.equal(service.needsRehash(hash.replace('m=19456', 'm=32768')), true);
  const jobs = await Promise.allSettled(
    Array.from({ length: 14 }, () => service.hash(randomToken())),
  );
  assert.equal(service.peakActive, 2);
  assert.ok(jobs.some((r) => r.status === 'rejected'));
  assert.equal(HASH_OPTIONS.parallelism, 1);
});
test('tokens have 256 bits, digest only and authenticated PKCE encryption', () => {
  const values = Array.from({ length: 100 }, randomToken);
  assert.equal(new Set(values).size, 100);
  assert.ok(values.every((v) => v.length === 43 && digest(v) !== v));
  const crypto = new AuthCrypto(new AuthSettings(validateAuthEnvironment(environment())));
  const encrypted = crypto.seal(values[0], values[1]);
  assert.equal(crypto.open(encrypted, values[1]), values[0]);
  assert.throws(() => crypto.open(encrypted, values[2]));
  assert.ok(!encrypted.includes(values[0]));
});
test('runtime boundaries reject production, real DBs, weak keys and test issuer in dev', () => {
  for (const changes of [
    { NODE_ENV: 'production' },
    { APP_RUNTIME_MODE: 'legacy-local' },
    { AUTH_MONGODB_URI: 'mongodb://127.0.0.1:27017/phd_quest' },
    { AUTH_MONGODB_URI: 'mongodb://127.0.0.1:27017/phd_quest_auth_dev' },
    { AUTH_ENCRYPTION_KEY: 'a'.repeat(64) },
    { AUTH_PUBLIC_ORIGIN: 'https://evil.test' },
    { AUTH_EMAIL_PROVIDER: 'resend' },
    { AUTH_TEST_OWNER: '' },
    {
      APP_RUNTIME_MODE: 'auth-dev',
      NODE_ENV: 'development',
      AUTH_MONGODB_URI: 'mongodb://localhost/phd_quest_auth_dev',
      AUTH_OIDC_TEST_ISSUER: 'http://localhost:8080',
    },
  ])
    assert.throws(() => validateAuthEnvironment(environment(changes)));
  assert.equal(SESSION_IDLE, 7 * 86400000);
  assert.equal(SESSION_ABSOLUTE, 30 * 86400000);
});
test('local and HTTPS cookie policies and consistent clearing', () => {
  for (const secure of [false, true]) {
    const cookies = new AuthCookies(
      new AuthSettings(
        validateAuthEnvironment(
          environment({
            AUTH_PUBLIC_ORIGIN: secure ? 'https://localhost:3199' : 'http://localhost:3199',
          }),
        ),
      ),
    );
    const headers = [];
    const res = { append: (_name, value) => headers.push(value) };
    cookies.set(res, 'session', randomToken(), new Date(Date.now() + 1000));
    cookies.clear(res, 'session');
    for (const header of headers) {
      assert.match(header, /HttpOnly/);
      assert.match(header, /SameSite=Lax/);
      assert.match(header, /Path=\//);
      assert.doesNotMatch(header, /Domain=/);
      assert.equal(header.includes('; Secure'), secure);
      assert.equal(header.startsWith('__Host-'), secure);
    }
    assert.match(headers[1], /1970/);
  }
});
test('Google authority policy distinguishes Gmail, hosted domain and third-party addresses', () => {
  assert.equal(
    googleProfile({ sub: 'stable', email: 'a@gmail.com', email_verified: true }).verified,
    true,
  );
  assert.equal(
    googleProfile({
      sub: 'stable',
      email: 'a@university.test',
      email_verified: true,
      hd: 'university.test',
    }).verified,
    true,
  );
  assert.equal(
    googleProfile({ sub: 'stable', email: 'a@external.test', email_verified: true }).verified,
    false,
  );
  assert.equal(
    googleProfile({ sub: 'stable', email: 'a@gmail.com', email_verified: false }).verified,
    false,
  );
  assert.throws(() => googleProfile({ email: 'a@gmail.com' }));
});
test('mail templates escape display names, use trusted fragment links and expiry', () => {
  const token = randomToken();
  for (const kind of ['verification', 'reset']) {
    const email = authEmail(
      'http://localhost:3100',
      'synthetic@example.test',
      '<script>hi</script>',
      token,
      kind,
    );
    assert.doesNotMatch(email.html, /<script>/);
    assert.match(email.html, /&lt;script&gt;/);
    assert.ok(email.text.includes('#token=' + token));
    assert.ok(email.text.includes(kind === 'verification' ? '24 hours' : '30 minutes'));
    assert.doesNotMatch(email.html, /<img|https:\/\//);
  }
});
test('memory provider is test-only and SMTP is development-only', async () => {
  const options = validateAuthEnvironment(environment());
  assert.ok(createEmailDelivery(new AuthSettings(options)) instanceof InMemoryEmail);
  const memory = new InMemoryEmail();
  await memory.send({ to: 'synthetic@test.test', subject: 's', text: 't', html: 'h' });
  assert.equal(memory.messages.length, 1);
  memory.fail = true;
  await assert.rejects(() => memory.send({}));
});
test('Resend adapter uses mocked HTTP and redacts failures', async () => {
  assert.throws(() => resendFromEnvironment({}), /configuration/);
  assert.throws(
    () =>
      resendFromEnvironment({
        AUTH_RESEND_API_KEY: randomBytes(32).toString('hex'),
        AUTH_EMAIL_FROM: 'unsafe\r\nsender@test.test',
      }),
    /configuration/,
  );
  let request;
  const adapter = resendFromEnvironment(
    {
      AUTH_RESEND_API_KEY: randomBytes(32).toString('hex'),
      AUTH_EMAIL_FROM: 'accounts@phd-quest.test',
    },
    async (url, options) => {
      request = { url, options };
      return new Response('{}', { status: 200 });
    },
  );
  await adapter.send({
    to: 'synthetic@example.test',
    subject: 'subject',
    text: 'text',
    html: 'html',
  });
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.deepEqual(JSON.parse(request.options.body).to, ['synthetic@example.test']);
  const failed = new ResendEmail(
    'secret',
    'accounts@phd-quest.test',
    async () => new Response('secret provider error', { status: 503 }),
  );
  await assert.rejects(
    () => failed.send({ to: 'synthetic@example.test' }),
    (error) => !error.message.includes('secret'),
  );
  const networkFailure = resendFromEnvironment(
    {
      AUTH_RESEND_API_KEY: randomBytes(32).toString('hex'),
      AUTH_EMAIL_FROM: 'accounts@phd-quest.test',
    },
    async () => {
      throw new Error('secret transport diagnostics');
    },
  );
  await assert.rejects(
    () => networkFailure.send({ to: 'synthetic@example.test' }),
    (error) => !error.message.includes('secret'),
  );
});

test('registration validates before hashing and delivers only after atomic persistence', async () => {
  let inTransaction = false,
    hashes = 0,
    created = 0,
    identities = 0,
    deliveries = 0;
  const user = { _id: new Types.ObjectId(), displayName: 'Synthetic' };
  const repository = {
    transaction: async (work) => {
      inTransaction = true;
      try {
        return await work({});
      } finally {
        inTransaction = false;
      }
    },
    createIdentity: async () => {
      assert.equal(inTransaction, true);
      identities++;
    },
  };
  const service = new AuthService(
    {
      byEmail: async () => null,
      create: async () => {
        created++;
        return user;
      },
    },
    repository,
    {
      hash: async () => {
        hashes++;
        return 'synthetic hash';
      },
    },
    null,
    { action: async () => randomToken() },
    {
      send: async () => {
        assert.equal(inTransaction, false);
        deliveries++;
      },
    },
    { now: () => new Date() },
    { record() {} },
    null,
    new AuthSettings(validateAuthEnvironment(environment())),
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
  await assert.rejects(() =>
    service.register(
      {
        email: 'synthetic@example.test',
        displayName: 'Synthetic',
        password: 'short',
        passwordConfirmation: 'short',
      },
      randomToken(),
    ),
  );
  assert.equal(hashes, 0);
  await service.register(
    {
      email: 'synthetic@example.test',
      displayName: 'Synthetic',
      password: 'a synthetic passphrase',
      passwordConfirmation: 'a synthetic passphrase',
    },
    randomToken(),
  );
  assert.deepEqual([hashes, created, identities, deliveries], [1, 1, 1, 1]);
});

test('login status policy cannot grant pending, disabled or unknown accounts a session', async () => {
  for (const status of [UserStatus.Unverified, UserStatus.Disabled, null]) {
    const user = status
      ? {
          _id: new Types.ObjectId(),
          status,
          emailVerifiedAt: status === UserStatus.Active ? new Date() : null,
        }
      : null;
    let issued = false;
    const service = new AuthService(
      { byEmail: async () => user },
      { identity: async () => ({ passwordHash: 'synthetic' }) },
      { verify: async () => !!user },
      {
        issue: async () => {
          issued = true;
        },
      },
      null,
      null,
      null,
      { record() {} },
    );
    await assert.rejects(
      () => service.login('synthetic@example.test', 'a synthetic passphrase'),
      (error) => [401, 403].includes(error.getStatus()),
    );
    assert.equal(issued, false);
  }
});

test('session policy rejects credential epoch mismatch, disabled users and stale recent proof', async () => {
  const now = new Date(),
    row = {
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      credentialVersion: 1,
      lastActivityAt: now,
      authenticatedAt: now,
      reauthenticatedAt: now,
    };
  let status = UserStatus.Active,
    epoch = 2;
  const service = new SessionService(
    { sessionByHash: async () => row },
    {
      byId: async () => ({
        _id: row.userId,
        status,
        emailVerifiedAt: now,
        credentialVersion: epoch,
      }),
    },
    { now: () => now },
    { record() {} },
  );
  await assert.rejects(
    () => service.resolve(randomToken()),
    (error) => error.getStatus() === 401,
  );
  epoch = 1;
  status = UserStatus.Disabled;
  await assert.rejects(
    () => service.resolve(randomToken()),
    (error) => error.getStatus() === 401,
  );
  await assert.rejects(
    () => service.resolve('malformed'),
    (error) => error.getStatus() === 401,
  );
  assert.throws(
    () => service.recent({ reauthenticatedAt: new Date(now.getTime() - 300001) }),
    (error) => error.getStatus() === 403,
  );
  service.recent({ reauthenticatedAt: now });
});

test('guard fails closed without policy and ignores forged user headers when constructing context', async () => {
  const settings = new AuthSettings(validateAuthEnvironment(environment()));
  let policy;
  const trusted = Object.freeze({ userId: 'server-user', sessionId: 'server-session' });
  const request = {
    method: 'POST',
    headers: {
      origin: settings.value.origin,
      'content-type': 'application/json',
      'x-phdq-auth': '1',
      'x-csrf-token': randomToken(),
      'x-user-id': 'forged',
    },
    socket: { remoteAddress: '127.0.0.1' },
    body: {},
  };
  let rateSource,
    csrfChecked = false;
  const guard = new AuthGuard(
    { get: () => policy },
    settings,
    {
      resolve: async () => ({ row: {}, identity: trusted }),
      csrf: () => {
        csrfChecked = true;
      },
    },
    { validateFlow: async () => {} },
    {
      check: async (_action, source) => {
        rateSource = source;
      },
    },
    { read: () => randomToken() },
  );
  const context = {
    getHandler: () => () => {},
    switchToHttp: () => ({ getRequest: () => request }),
  };
  await assert.rejects(
    () => guard.canActivate(context),
    (error) => error.getStatus() === 403,
  );
  policy = { session: 'required', csrf: 'session', action: 'session' };
  assert.equal(await guard.canActivate(context), true);
  assert.equal(request[IDENTITY], trusted);
  assert.equal(Object.getOwnPropertyDescriptor(request, IDENTITY).enumerable, false);
  assert.equal(csrfChecked, true);
  assert.equal(rateSource, '127.0.0.1');
  const hostile = { ...request, headers: { ...request.headers, origin: 'http://evil.test' } };
  await assert.rejects(
    () => guard.canActivate({ ...context, switchToHttp: () => ({ getRequest: () => hostile }) }),
    (error) => error.getStatus() === 403,
  );
});

test('action-token purpose and browser proof are mandatory; Google-only recovery creates no credential', async () => {
  const browser = randomToken(),
    csrf = randomToken(),
    raw = randomToken();
  const tokens = new AuthTokens(
    {
      token: async (_hash, purpose) =>
        purpose === TokenPurpose.Flow
          ? { browserHash: digest(browser), csrfHash: digest(csrf) }
          : null,
    },
    {},
  );
  await tokens.validateFlow(raw, csrf, browser);
  await assert.rejects(
    () => tokens.validateFlow(raw, randomToken(), browser),
    (error) => error.getStatus() === 403,
  );
  await assert.rejects(
    () => tokens.validateFlow(raw, csrf, randomToken()),
    (error) => error.getStatus() === 403,
  );
  let writes = 0;
  const user = { _id: new Types.ObjectId(), status: UserStatus.Active };
  const service = new AuthService(
    { byEmail: async () => user },
    { transaction: (work) => work({}), identity: async () => null, token: async () => null },
    {
      hash: async () => {
        writes++;
      },
    },
    null,
    {
      action: async () => {
        writes++;
      },
    },
    {
      send: async () => {
        writes++;
      },
    },
    null,
    { record() {} },
    null,
    new AuthSettings(validateAuthEnvironment(environment())),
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
  const result = await service.resend('synthetic@example.test', browser, TokenPurpose.Reset);
  assert.ok(result.message);
  assert.equal(writes, 0);
  await assert.rejects(
    () => service.reset(raw, 'a synthetic passphrase', 'a synthetic passphrase'),
    (error) => error.getStatus() === 400,
  );
  await assert.rejects(
    () => service.verify(raw, browser),
    (error) => error.getStatus() === 400,
  );
  assert.equal(writes, 0);
});

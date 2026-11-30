const { randomBytes, randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const { reserveDatabase, releaseDatabase } = require('../safety/owned-database.cjs');
const {
  AuthRepository,
} = require('../../dist-auth/modules/auth/persistence/repositories/auth.repository');
const {
  UsersRepository,
} = require('../../dist-auth/modules/users/persistence/repositories/users.repository');
const {
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const secret = () => randomBytes(32).toString('hex');
function environment(extra = {}) {
  return {
    APP_RUNTIME_MODE: 'auth-test',
    NODE_ENV: 'test',
    AUTH_PORT: '3199',
    AUTH_MONGODB_URI:
      'mongodb://127.0.0.1:27017/phd_quest_auth_test_' +
      randomBytes(16).toString('hex') +
      '?directConnection=true',
    AUTH_TEST_OWNER: randomUUID(),
    AUTH_PUBLIC_ORIGIN: 'http://localhost:3199',
    AUTH_ENCRYPTION_KEY: secret(),
    AUTH_RATE_KEY: secret(),
    ...extra,
  };
}
class TestClock extends AuthClock {
  constructor() {
    super();
    this.instant = Date.now();
  }
  now() {
    return new Date(this.instant);
  }
  advance(ms) {
    this.instant += ms;
  }
}
async function harness(extra = {}, testImports = [], targetUri, listenPort = 0) {
  assert.ok(
    !extra.AUTH_EMAIL_PROVIDER || extra.AUTH_EMAIL_PROVIDER === 'memory',
    'Automated API tests require memory email',
  );
  assert.ok(
    !extra.AUTH_RESEND_API_KEY && !extra.AUTH_RESEND_TEST_RECIPIENT,
    'Automated API tests reject live email configuration',
  );
  assert.ok(
    !extra.AUTH_GOOGLE_CLIENT_ID ||
      (extra.AUTH_GOOGLE_CLIENT_ID === 'mock-client' && extra.AUTH_OIDC_TEST_ISSUER),
    'Automated API tests require the signed mock OIDC provider',
  );
  const seed = new URL(process.env.AUTH_TEST_MONGODB_URI ?? '');
  assert.equal(
    seed.pathname,
    '/phd_quest_auth_test',
    'Explicit auth-test seed required; never a real database',
  );
  assert.ok(['127.0.0.1', 'localhost', 'mongodb'].includes(seed.hostname));
  seed.pathname = '/phd_quest_auth_test_' + randomBytes(16).toString('hex');
  if (targetUri) {
    const target = new URL(targetUri);
    assert.equal(target.protocol, seed.protocol);
    assert.equal(target.host, seed.host);
    assert.match(target.pathname, /^\/phd_quest_auth_test_[a-f0-9]{32}$/);
    assert.equal(target.searchParams.has('dbName'), false);
  }
  const uri = targetUri ?? seed.href,
    owner = await reserveDatabase(uri),
    clock = new TestClock();
  let app;
  try {
    const env = environment({ ...extra, AUTH_MONGODB_URI: uri, AUTH_TEST_OWNER: owner });
    app = await createAuthApplication(env, clock, false, testImports);
    await app.listen(listenPort, '127.0.0.1');
    const base = await app.getUrl();
    return {
      app,
      env,
      clock,
      base,
      repo: app.get(AuthRepository),
      users: app.get(UsersRepository),
      mail: app.get(EMAIL_DELIVERY),
      client: () => new Client(base, env.AUTH_PUBLIC_ORIGIN),
      async close() {
        await app.close();
        await releaseDatabase(uri);
      },
    };
  } catch (error) {
    if (app) await app.close();
    await releaseDatabase(uri);
    throw error;
  }
}
class Client {
  constructor(base, origin) {
    this.base = base;
    this.origin = origin;
    this.jar = new Map();
    this.csrf = '';
  }
  async request(path, body, options = {}) {
    const headers = {
      ...(body !== undefined
        ? {
            'Content-Type': 'application/json',
            Origin: this.origin,
            'X-PhDQ-Auth': '1',
            'X-CSRF-Token': this.csrf,
          }
        : {}),
      Cookie: [...this.jar].map(([k, v]) => k + '=' + v).join('; '),
      ...options.headers,
    };
    const response = await fetch(this.base + '/api' + path, {
      method: options.method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0],
        equals = pair.indexOf('=');
      const name = pair.slice(0, equals),
        value = pair.slice(equals + 1);
      if (value) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    const result = await response.json();
    if (result?.csrfToken) this.csrf = result.csrfToken;
    return { status: response.status, body: result, headers: response.headers };
  }
  flow() {
    return this.request('/auth/flow', {});
  }
}
const PASSWORD = 'a long research passphrase';
function tokenFrom(message) {
  const match = message?.text.match(/#token=([A-Za-z0-9_-]{43})/);
  assert.ok(match, 'Expected synthetic action email');
  return match[1];
}
async function register(h, client, email, name = 'Synthetic Researcher') {
  await client.flow();
  const result = await client.request('/auth/register', {
    email,
    displayName: name,
    password: PASSWORD,
    passwordConfirmation: PASSWORD,
  });
  assert.equal(result.status, 202);
  return tokenFrom(h.mail.messages.at(-1));
}
async function verified(h, client, email) {
  const token = await register(h, client, email);
  assert.equal((await client.request('/auth/email/verify', { token })).status, 200);
  const login = await client.request('/auth/login', { email, password: PASSWORD });
  assert.equal(login.status, 200);
  return login;
}
module.exports = { environment, harness, Client, PASSWORD, tokenFrom, register, verified };

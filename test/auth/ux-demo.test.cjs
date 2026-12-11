const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { validateAuthEnvironment } = require('../../dist-auth/auth/auth-settings');
const { environment, URI, DATABASE, ownedDatabase } = require('../../scripts/ux-demo/config.cjs');
const { localEnvironment } = require('../../scripts/start-auth.cjs');
const {
  createEmailDelivery,
  InMemoryEmail,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const config = {
  encryptionKey: randomBytes(32).toString('hex'),
  rateKey: randomBytes(32).toString('hex'),
};
const demo = () => environment(config);

test('demo uses normal development authentication with a dedicated local database and captured email', () => {
  const options = validateAuthEnvironment(demo());
  assert.equal(options.database, DATABASE);
  assert.equal(options.uri, URI);
  assert.equal(options.port, 3000);
  assert.equal(options.mode, 'auth-dev');
  assert.equal(options.emailProvider, 'memory');
  assert.equal(options.google, null);
  assert.deepEqual(options.origins, ['http://localhost:4200']);
  assert.ok(createEmailDelivery({ value: options }) instanceof InMemoryEmail);
});
test('demo refuses research/remote databases, alternative origins, ports and runtime modes', () => {
  for (const overrides of [
    { AUTH_MONGODB_URI: URI.replace(DATABASE, 'phd_quest_auth_dev') },
    { AUTH_MONGODB_URI: URI.replace(DATABASE, 'phd_quest') },
    { AUTH_MONGODB_URI: URI.replace('127.0.0.1', 'example.com') },
    { AUTH_MONGODB_URI: URI + '&dbName=phd_quest_auth_dev' },
    { AUTH_UX_DEMO: undefined },
    { AUTH_UX_DEMO: 'true' },
    { AUTH_PORT: '3100' },
    { APP_RUNTIME_MODE: 'auth-test', NODE_ENV: 'test' },
    { APP_RUNTIME_MODE: 'auth-production', NODE_ENV: 'production' },
    { AUTH_PUBLIC_ORIGIN: 'https://phd-quest.pages.dev' },
    { AUTH_ALLOWED_ORIGINS: 'http://localhost:4200,http://localhost:4300' },
  ])
    assert.throws(() => validateAuthEnvironment({ ...demo(), ...overrides }));
});
test('demo refuses live providers, production credentials and test authentication overrides', () => {
  for (const overrides of [
    { AUTH_EMAIL_PROVIDER: 'resend' },
    { AUTH_EMAIL_PROVIDER: 'mailpit' },
    { AUTH_RESEND_API_KEY: 'not-a-live-key' },
    { AUTH_GOOGLE_CLIENT_ID: 'not-a-live-client' },
    { AUTH_GOOGLE_CLIENT_SECRET: 'not-a-live-secret' },
    { AUTH_PROXY_SECRET: 'not-a-live-key' },
    { AUTH_DATABASE_ID: 'not-a-production-id' },
    { AUTH_OIDC_TEST_ISSUER: 'http://localhost:3199' },
    { AUTH_TEST_OWNER: 'not-a-test-owner' },
  ])
    assert.throws(() => validateAuthEnvironment({ ...demo(), ...overrides }));
});
test('ordinary development startup stays pinned and memory email stays demo/test-only', () => {
  assert.throws(() => localEnvironment(demo(), {}));
  const normal = {
    ...demo(),
    AUTH_UX_DEMO: undefined,
    AUTH_MONGODB_URI: URI.replace(DATABASE, 'phd_quest_auth_dev'),
    AUTH_EMAIL_PROVIDER: 'mailpit',
  };
  assert.equal(validateAuthEnvironment(normal).database, 'phd_quest_auth_dev');
  assert.throws(() => validateAuthEnvironment({ ...normal, AUTH_EMAIL_PROVIDER: 'memory' }));
  assert.throws(() =>
    createEmailDelivery({ value: { ...validateAuthEnvironment(normal), emailProvider: 'memory' } }),
  );
});

test('demo ownership refuses unrelated data without issuing a write', async () => {
  for (const marker of [null, { _id: 'auth-dev', uxDemoOwner: 'another-owner' }]) {
    let writes = 0;
    const client = {
      db(name) {
        assert.equal(name, DATABASE);
        return {
          listCollections: () => ({ toArray: async () => [{ name: 'existing_data' }] }),
          collection: () => ({
            findOne: async () => marker,
            insertOne: async () => {
              writes++;
            },
          }),
        };
      },
    };
    await assert.rejects(
      ownedDatabase(client, { owner: 'expected-owner' }, true),
      /ownership proof failed/,
    );
    assert.equal(writes, 0);
  }
});

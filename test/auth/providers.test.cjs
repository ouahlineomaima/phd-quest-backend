const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { environment, harness } = require('./helpers.cjs');
const { AuthSettings, validateAuthEnvironment } = require('../../dist-auth/auth/auth-settings');
const {
  MailpitEmail,
  ResendEmail,
  createEmailDelivery,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const fakeKey = () => randomBytes(32).toString('hex');
const live = () => ({
  ...environment(),
  APP_RUNTIME_MODE: 'auth-dev',
  NODE_ENV: 'development',
  AUTH_MONGODB_URI: 'mongodb://127.0.0.1:27017/phd_quest_auth_dev?replicaSet=rs0',
  AUTH_PUBLIC_ORIGIN: 'http://localhost:4300',
  AUTH_GOOGLE_CLIENT_ID: 'mock-client',
  AUTH_GOOGLE_CLIENT_SECRET: 'mock-client-secret',
  AUTH_GOOGLE_REDIRECT_URI: 'http://localhost:4300/api/auth/google/callback',
  AUTH_EMAIL_PROVIDER: 'resend',
  AUTH_RESEND_API_KEY: fakeKey(),
  AUTH_EMAIL_FROM: 'PhD Quest <onboarding@resend.dev>',
  AUTH_RESEND_TEST_RECIPIENT: 'Allowed@example.test',
});

test('development defaults to Mailpit without a live opt-in, even if unused keys exist', () => {
  const env = live();
  delete env.AUTH_EMAIL_PROVIDER;
  const settings = new AuthSettings(validateAuthEnvironment(env));
  assert.equal(settings.value.emailProvider, 'mailpit');
  assert.equal(settings.value.resend, undefined);
  assert.ok(createEmailDelivery(settings) instanceof MailpitEmail);
});
test('explicit development Resend validates shared sender, recipient and the common Google callback', () => {
  const options = validateAuthEnvironment(live());
  assert.equal(options.emailProvider, 'resend');
  assert.equal(options.resend.testRecipient, 'allowed@example.test');
  assert.equal(options.google.redirect, 'http://localhost:4300/api/auth/google/callback');
  assert.equal(options.secureCookies, false);
});
for (const [name, value] of Object.entries({
  AUTH_RESEND_API_KEY: ['', 'short', 'x'.repeat(513), 'secret with whitespace'],
  AUTH_RESEND_TEST_RECIPIENT: [
    '',
    'invalid',
    'a@example.test,b@example.test',
    'a@example.test\r\nBcc:other@example.test',
  ],
  AUTH_EMAIL_FROM: ['', 'invalid', 'sender@example.test\r\nBcc:bad'],
})) {
  test('explicit live configuration rejects invalid ' + name, () => {
    for (const invalid of value)
      assert.throws(
        () => validateAuthEnvironment({ ...live(), [name]: invalid }),
        (error) => !String(error).includes('Bcc:'),
      );
  });
}
test('test mode refuses Resend and production startup remains refused', () => {
  assert.throws(() =>
    validateAuthEnvironment({
      ...environment(),
      AUTH_EMAIL_PROVIDER: 'resend',
      AUTH_RESEND_API_KEY: fakeKey(),
    }),
  );
  assert.throws(() => validateAuthEnvironment({ ...live(), NODE_ENV: 'production' }));
  assert.throws(() =>
    validateAuthEnvironment({ ...live(), AUTH_OIDC_TEST_ISSUER: 'http://localhost:12345' }),
  );
  assert.throws(() =>
    validateAuthEnvironment({
      ...live(),
      AUTH_GOOGLE_REDIRECT_URI: 'http://localhost:3100/api/auth/google/callback',
    }),
  );
});
test('runtime Resend delivers only the exact configured address through mocked HTTP', async () => {
  const calls = [];
  const adapter = createEmailDelivery(
    new AuthSettings(validateAuthEnvironment(live())),
    async (url, options) => {
      calls.push({ url, options });
      return new Response('{}', { status: 200 });
    },
  );
  assert.ok(adapter instanceof ResendEmail);
  const message = {
    to: 'allowed@example.test',
    subject: 'Verify',
    text: 'synthetic',
    html: '<p>synthetic</p>',
  };
  for (const recipient of [
    'another@example.test',
    'allowed+other@example.test',
    'allowed@example.test,another@example.test',
    'Allowed <allowed@example.test>',
  ])
    await assert.rejects(() => adapter.send({ ...message, to: recipient }), /recipient/);
  assert.equal(calls.length, 0);
  await adapter.send({ ...message, to: 'ALLOWED@EXAMPLE.TEST' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(JSON.parse(calls[0].options.body).to, ['ALLOWED@EXAMPLE.TEST']);
  assert.equal(JSON.parse(calls[0].options.body).from, 'PhD Quest <onboarding@resend.dev>');
});
test('live HTTP/network errors stay generic and never fall back to Mailpit', async () => {
  for (const send of [
    async () => new Response('private provider response', { status: 403 }),
    async () => {
      throw Error('private transport credential');
    },
  ]) {
    let calls = 0;
    const adapter = createEmailDelivery(
      new AuthSettings(validateAuthEnvironment(live())),
      async (...args) => {
        calls++;
        return send(...args);
      },
    );
    await assert.rejects(
      () => adapter.send({ to: 'allowed@example.test', subject: 's', text: 't', html: 'h' }),
      (error) => error.message === 'Email provider unavailable',
    );
    assert.equal(calls, 1);
  }
  assert.throws(
    () =>
      createEmailDelivery(
        new AuthSettings({ ...validateAuthEnvironment(live()), resend: undefined }),
      ),
    /recipient/,
  );
});
test('Mailpit still rejects non-synthetic addresses before SMTP', async () => {
  const env = live();
  env.AUTH_EMAIL_PROVIDER = 'mailpit';
  await assert.rejects(
    () =>
      createEmailDelivery(new AuthSettings(validateAuthEnvironment(env))).send({
        to: 'someone@gmail.com',
      }),
    /synthetic/,
  );
});
test('automated API harness refuses live provider options before database reservation', async () => {
  await assert.rejects(
    () => harness({ AUTH_EMAIL_PROVIDER: 'resend', AUTH_RESEND_API_KEY: fakeKey() }),
    /Automated/,
  );
  await assert.rejects(
    () =>
      harness({
        AUTH_GOOGLE_CLIENT_ID: 'external-client',
        AUTH_GOOGLE_CLIENT_SECRET: 'external-secret',
      }),
    /Automated/,
  );
});
test('Compose delegates provider selection to the ignored env file and corrected example callback', () => {
  const compose = fs.readFileSync(
    path.join(__dirname, '../../infra/docker-compose.auth.yml'),
    'utf8',
  );
  assert.match(compose, /env_file: \.env\.auth/);
  assert.doesNotMatch(compose, /AUTH_EMAIL_PROVIDER:/);
  const example = fs.readFileSync(path.join(__dirname, '../../infra/.env.auth.example'), 'utf8');
  assert.match(example, /AUTH_EMAIL_PROVIDER=mailpit/);
  assert.match(example, /AUTH_RESEND_TEST_RECIPIENT/);
  assert.match(
    example,
    /AUTH_GOOGLE_REDIRECT_URI=http:\/\/localhost:4300\/api\/auth\/google\/callback/,
  );
});

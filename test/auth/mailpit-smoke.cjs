const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Client, PASSWORD } = require('./helpers.cjs');
async function main() {
  assert.equal(process.env.AUTH_MAILPIT_SMOKE, '1', 'Explicit local SMTP smoke opt-in required');
  const client = new Client('http://127.0.0.1:3100', 'http://localhost:3100');
  const email = 'smtp-' + randomBytes(6).toString('hex') + '@example.test';
  async function action(subject) {
    const list = await (await fetch('http://127.0.0.1:8025/api/v1/messages')).json();
    const row = list.messages.find(
      (m) => m.Subject.includes(subject) && m.To.some((to) => to.Address === email),
    );
    assert.ok(row, 'SMTP message must arrive in local Mailpit');
    const message = await (await fetch('http://127.0.0.1:8025/api/v1/message/' + row.ID)).json();
    assert.ok(message.Text.includes(subject === 'Verify' ? '24 hours' : '30 minutes'));
    assert.ok(message.HTML.includes('PhD Quest'));
    const match = message.Text.match(
      /http:\/\/localhost:3100\/auth\/[^\s]+#token=([A-Za-z0-9_-]{43})/,
    );
    assert.ok(match);
    return match[1];
  }
  await client.flow();
  assert.equal(
    (
      await client.request('/auth/register', {
        email,
        displayName: 'Synthetic SMTP Researcher',
        password: PASSWORD,
        passwordConfirmation: PASSWORD,
      })
    ).status,
    202,
  );
  const verification = await action('Verify');
  assert.equal((await client.request('/auth/email/verify', { token: verification })).status, 200);
  assert.equal((await client.request('/auth/login', { email, password: PASSWORD })).status, 200);
  const recovery = new Client('http://127.0.0.1:3100', 'http://localhost:3100');
  await recovery.flow();
  assert.equal((await recovery.request('/auth/password/forgot', { email })).status, 202);
  const reset = await action('Reset'),
    password = PASSWORD + ' recovered';
  assert.equal(
    (
      await recovery.request('/auth/password/reset', {
        token: reset,
        password,
        passwordConfirmation: password,
      })
    ).status,
    200,
  );
  assert.equal((await client.request('/auth/me')).status, 401);
  assert.equal((await recovery.request('/auth/login', { email, password: PASSWORD })).status, 401);
  assert.equal((await recovery.request('/auth/login', { email, password })).status, 200);
  assert.equal((await recovery.request('/auth/logout', {})).status, 200);
  console.log(
    'PASS: local SMTP registration, 24-hour verification, 30-minute recovery, reset, old-password denial, prior-session revocation and final logout. Synthetic account only; no external delivery.',
  );
}
main().catch((error) => {
  console.error(
    error instanceof assert.AssertionError ? error.message : 'Local Mailpit smoke failed',
  );
  process.exitCode = 1;
});

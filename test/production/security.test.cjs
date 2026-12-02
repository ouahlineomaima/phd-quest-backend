const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthGuard } = require('../../dist-auth/modules/auth/api/guards/auth.guard');
const { findings } = require('../../scripts/scan-outgoing.cjs');
test('production gateway never bypasses exact origin, JSON, custom header or flow CSRF', async () => {
  const settings = { value: { mode: 'auth-production', origins: ['https://fixture.pages.dev'] } };
  let csrf = 0;
  const guard = new AuthGuard(
    { get: () => ({ session: 'none', csrf: 'flow', action: 'flow' }) },
    settings,
    {},
    {
      validateFlow: async () => {
        csrf++;
        throw Error('Fixture invalid CSRF');
      },
    },
    { check: async () => {} },
    { read: () => 'fixture' },
  );
  const headers = {
    origin: 'https://fixture.pages.dev',
    'content-type': 'application/json',
    'x-phdq-auth': '1',
    'x-phdq-client-ip': '192.0.2.1',
  };
  const context = (patch) => ({
    getHandler: () => null,
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'POST',
        headers: { ...headers, ...patch },
        socket: { remoteAddress: '127.0.0.1' },
      }),
    }),
  });
  for (const patch of [
    { origin: 'https://attacker.invalid' },
    { origin: undefined },
    { 'content-type': 'text/plain' },
    { 'x-phdq-auth': undefined },
    { 'sec-fetch-site': 'cross-site' },
  ])
    await assert.rejects(
      () => guard.canActivate(context(patch)),
      (e) => e.getStatus() === 403,
    );
  assert.equal(csrf, 0);
  await assert.rejects(() => guard.canActivate(context({})), /Fixture invalid CSRF/);
  assert.equal(csrf, 1);
});
test('publication scanner detects secrets without returning their values and allows explicit synthetic Atlas fixtures', () => {
  const fixture = 'a-production-secret-that-is-not-real';
  assert.deepEqual(findings('prefix ' + fixture, [fixture]), ['local-secret-value']);
  assert.ok(findings(['-----BEGIN', 'PRIVATE KEY-----'].join(' ')).includes('private-key'));
  assert.ok(findings('GOCSPX-' + 'fixture'.repeat(6)).includes('google-secret'));
  assert.ok(
    findings(
      ['mongodb+srv:', '//', 'real-user:', 'real-pass', '@fixture.mongodb.net/db'].join(''),
    ).includes('credential-uri'),
  );
  assert.deepEqual(findings('mongodb+srv://synthetic:fixture-password@fixture.mongodb.net/db'), []);
});

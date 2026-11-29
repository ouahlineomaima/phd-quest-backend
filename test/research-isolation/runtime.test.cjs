const test = require('node:test');
const assert = require('node:assert/strict');
const { RequestMethod } = require('@nestjs/common');
const { RESEARCH_CONTROLLERS } = require('../../dist-auth/auth/research-application.module');
const { coreHarness } = require('./helpers.cjs');
const { knownPermission } = require('../../dist-auth/modules/workspaces/business/permissions');
const rows = [];
for (const controller of RESEARCH_CONTROLLERS) {
  const prefix = Reflect.getMetadata('path', controller);
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = controller.prototype[name];
    if (name === 'constructor' || Reflect.getMetadata('method', handler) === undefined) continue;
    const method = RequestMethod[Reflect.getMetadata('method', handler)],
      suffix = Reflect.getMetadata('path', handler);
    rows.push({
      controller: controller.name,
      method,
      path: ('/' + prefix + '/' + suffix).replace(/\/$/, '').replaceAll('//', '/'),
      handler,
      type: controller,
    });
  }
}
test('complete product route surface has explicit authentication, workspace permissions and mutation CSRF', () => {
  assert.ok(rows.length >= 70, JSON.stringify({ routes: rows.length }));
  const keys = new Set();
  for (const r of rows) {
    const key = r.method + ' ' + r.path;
    assert.equal(keys.has(key), false, key);
    keys.add(key);
    assert.deepEqual(
      Reflect.getMetadata('__guards__', r.type).map((t) => t.name),
      ['AuthGuard', 'WorkspaceGuard', 'WorkspacePermissionsGuard'],
    );
    const permissions = Reflect.getMetadata('phdq.workspace.permissions', r.handler);
    assert.ok(permissions?.length && permissions.every(knownPermission), key);
    const policy = Reflect.getMetadata('phdq.auth.policy', r.handler);
    assert.equal(policy.session, 'required', key);
    assert.equal(policy.csrf, r.method === 'GET' ? 'none' : 'session', key);
    assert.doesNotMatch(r.path, /migration|operator|debug|test/);
  }
});
test(
  'actual complete HTTP runtime denies anonymous access on every product route',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const anonymous = h.client();
    for (const r of rows) {
      const url = r.path
        .replace(/:levelNumber|:number|:year/g, '1')
        .replace(/:checkpointId/g, 'synthetic-checkpoint')
        .replace(/:[A-Za-z]+/g, '012345678901234567890123');
      const result = await anonymous.request(url, r.method === 'GET' ? undefined : {}, {
        method: r.method,
      });
      assert.equal(result.status, 401, r.method + ' ' + url + ' ' + JSON.stringify(result.body));
      assert.doesNotMatch(
        JSON.stringify(result.body),
        /ObjectId|Mongo|stack|workspaceId|passwordHash/,
      );
    }
  },
);
test(
  'complete runtime enforces CORS, cookies, parser bounds, ownership and ordinary-user exclusions',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const a = await h.actor('runtime-security@example.test');
    const preflight = await fetch(h.base + '/api/roadmap/0', {
      method: 'OPTIONS',
      headers: {
        Origin: h.env.AUTH_PUBLIC_ORIGIN,
        'Access-Control-Request-Method': 'PATCH',
        'Access-Control-Request-Headers': 'If-Match,X-CSRF-Token,X-PhDQ-Auth,Content-Type',
      },
    });
    assert.equal(preflight.headers.get('access-control-allow-origin'), h.env.AUTH_PUBLIC_ORIGIN);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.match(preflight.headers.get('access-control-allow-methods'), /PATCH/);
    assert.match(preflight.headers.get('access-control-allow-methods'), /DELETE/);
    assert.match(preflight.headers.get('access-control-allow-headers'), /If-Match/i);
    const foreign = await fetch(h.base + '/api/roadmap/0', {
      method: 'OPTIONS',
      headers: { Origin: 'https://untrusted.example', 'Access-Control-Request-Method': 'PATCH' },
    });
    assert.equal(foreign.headers.get('access-control-allow-origin'), null);
    assert.equal(
      (
        await a.client.request(
          '/research/initialization',
          {},
          { headers: { Origin: 'http://localhost:3199.evil.example' } },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await a.client.request(
          '/research/initialization',
          {},
          { headers: { 'sec-fetch-site': 'cross-site' } },
        )
      ).status,
      403,
    );
    assert.equal(
      (await a.client.request('/research/initialization', { userId: a.context.userId })).status,
      400,
    );
    assert.equal((await a.client.request('/research/initialization', '{')).status, 400);
    assert.equal(
      (await a.client.request('/auth/login', { padding: 'x'.repeat(9000) })).status,
      413,
    );
    assert.equal(
      (await a.client.request('/backup/preview', { padding: 'x'.repeat(21 * 1024 * 1024) })).status,
      413,
    );
    for (const p of [
      '/goals/migration/preview',
      '/operators/migrate',
      '/test/fixture',
      '/internal/backup',
    ])
      assert.equal((await a.client.request(p)).status, 404);
  },
);
module.exports = {
  routeInventory: rows.map(({ controller, method, path }) => ({ controller, method, path })),
};

const assert = require('node:assert/strict');
class DemoClient {
  constructor(base = 'http://127.0.0.1:3000') {
    this.base = base;
    this.jar = new Map();
    this.csrf = '';
  }
  async request(route, body, { method, record } = {}) {
    const response = await fetch(this.base + '/api' + route, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      redirect: 'error',
      headers: {
        Cookie: [...this.jar].map(([key, value]) => key + '=' + value).join('; '),
        ...(body === undefined
          ? {}
          : {
              'Content-Type': 'application/json',
              Origin: 'http://localhost:4200',
              'X-PhDQ-Auth': '1',
              'X-CSRF-Token': this.csrf,
            }),
        ...(record ? { 'If-Match': JSON.stringify(record.editVersion) } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0],
        i = pair.indexOf('=');
      if (pair.slice(i + 1)) this.jar.set(pair.slice(0, i), pair.slice(i + 1));
      else this.jar.delete(pair.slice(0, i));
    }
    const result = await response.json();
    if (!response.ok)
      throw new Error(`${route}: HTTP ${response.status} ${JSON.stringify(result)}`);
    if (result.csrfToken) this.csrf = result.csrfToken;
    return result;
  }
  patch(route, body, record) {
    return this.request(route, body, { method: 'PATCH', record });
  }
  async login(config) {
    await this.request('/auth/flow', {});
    const result = await this.request('/auth/login', {
      email: config.email,
      password: config.password,
    });
    assert.ok(this.jar.size, 'Expected normal session cookies');
    return result;
  }
}
module.exports = { DemoClient };

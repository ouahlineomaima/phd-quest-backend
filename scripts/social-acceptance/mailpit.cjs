/* global AbortSignal */
const assert = require('node:assert/strict');
const origin = 'http://127.0.0.1:8025';
async function messages() {
  const r = await fetch(origin + '/api/v1/messages?limit=100', {
    signal: AbortSignal.timeout(5000),
  });
  assert.ok(r.ok, 'Local Mailpit must be available');
  return (await r.json()).messages ?? [];
}
async function token(email) {
  assert.match(email, /@social-acceptance\.test$/);
  for (let i = 0; i < 10; i++) {
    const rows = await messages();
    for (const row of rows.filter((r) => r.To?.some((t) => t.Address === email))) {
      const r = await fetch(origin + '/api/v1/message/' + encodeURIComponent(row.ID), {
        signal: AbortSignal.timeout(5000),
      });
      const body = await r.json();
      const found = (body.Text ?? '').match(/#token=([A-Za-z0-9_-]{43})/);
      if (found) return found[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw Error('Synthetic verification email not captured');
}
module.exports = { messages, token };

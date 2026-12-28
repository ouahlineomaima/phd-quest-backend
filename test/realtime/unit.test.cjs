const test = require('node:test'),
  assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { StreamWriter } = require('../../dist/modules/realtime/business/services/stream-writer');
const {
  realtimeSettings,
  REALTIME_LIMITS,
} = require('../../dist/modules/realtime/business/services/realtime-settings');
const {
  beginCommitScope,
  afterConfirmedCommit,
  finishCommitScope,
} = require('../../dist/database/transaction-commit');
const { validateEvent } = require('../../dist/modules/realtime/api/dtos/event.dto');
test('real-time configuration is disabled and bounded by default and rejects malformed activation/capacity', () => {
  assert.equal(realtimeSettings({}).enabled, false);
  assert.equal(realtimeSettings({}).maxConnections, 16);
  for (const env of [
    { REALTIME_ENABLED: '1' },
    { REALTIME_MAX_CONNECTIONS: '0' },
    { REALTIME_MAX_CONNECTIONS: '65' },
    { REALTIME_ENABLED: 'TRUE' },
  ])
    assert.throws(() => realtimeSettings(env));
  assert.equal(REALTIME_LIMITS.retentionMs, 7 * 86400000);
});
test('post-commit scopes discard aborted/retried attempts and emit only after confirmed commit', () => {
  const tx = { inTransaction: () => true },
    calls = [];
  assert.throws(() => afterConfirmedCommit(tx, 'audience', () => {}));
  beginCommitScope(tx);
  afterConfirmedCommit(tx, 'audience', () => calls.push('aborted'));
  finishCommitScope(tx, false);
  assert.deepEqual(calls, []);
  beginCommitScope(tx);
  afterConfirmedCommit(tx, 'audience', () => calls.push('old-attempt'));
  beginCommitScope(tx);
  afterConfirmedCommit(tx, 'audience', () => calls.push('confirmed'));
  assert.deepEqual(calls, []);
  finishCommitScope(tx, true);
  assert.deepEqual(calls, ['confirmed']);
  finishCommitScope(tx, true);
  assert.deepEqual(calls, ['confirmed']);
});
test('registered minimal event payloads reject extra fields and unregistered types', () => {
  const event = {
    type: 'sync.invalidated',
    aggregate: { type: 'goals', id: 'stable-id', version: 1 },
    payload: { reason: 'updated' },
  };
  assert.deepEqual(validateEvent(event), event);
  assert.throws(() => validateEvent({ ...event, type: 'arbitrary.event' }));
  assert.throws(() =>
    validateEvent({ ...event, payload: { reason: 'updated', title: 'private content' } }),
  );
  assert.throws(() => validateEvent({ ...event, audience: 'caller-selected' }));
});
test('slow writers enforce frame/queue bounds and remove drain listeners idempotently', () => {
  class Response extends EventEmitter {
    writableLength = 0;
    destroyed = false;
    write(frame) {
      this.writableLength += Buffer.byteLength(frame);
      return false;
    }
  }
  const res = new Response();
  let closed = 0,
    writer;
  writer = new StreamWriter(res, () => {
    closed++;
    writer.close();
  });
  assert.equal(writer.write('x'.repeat(REALTIME_LIMITS.frameBytes + 1)), false);
  assert.equal(closed, 1);
  assert.equal(writer.write('x'), false);
  const slow = new Response();
  let failures = 0;
  const buffer = new StreamWriter(slow, () => {
    failures++;
    buffer.close();
  });
  for (let n = 0; n < 8; n++) buffer.write('x'.repeat(REALTIME_LIMITS.frameBytes));
  assert.equal(failures, 1);
  assert.ok(buffer.peakBytes <= REALTIME_LIMITS.queueBytes + REALTIME_LIMITS.frameBytes);
  buffer.close();
  buffer.close();
  assert.equal(slow.listenerCount('drain'), 0);
});
test('a stalled slow consumer is disconnected at the bounded drain deadline', async () => {
  const response = new EventEmitter();
  response.writableLength = 1;
  response.destroyed = false;
  response.write = () => false;
  let count = 0;
  const began = Date.now();
  let writer;
  const keepAlive = setTimeout(() => {}, 6000);
  await new Promise((resolve) => {
    writer = new StreamWriter(response, () => {
      count++;
      writer.close();
      resolve();
    });
    writer.write('small frame');
  });
  clearTimeout(keepAlive);
  assert.equal(count, 1);
  assert.ok(Date.now() - began >= 4900 && Date.now() - began < 6000);
  assert.equal(response.listenerCount('drain'), 0);
});

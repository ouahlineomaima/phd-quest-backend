const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  atStage,
  observe,
  failure,
  cleanup,
} = require('../../scripts/research-migration/atlas-diagnostics.cjs');
const secret = 'SYNTHETIC_PRIVATE_CANARY_DO_NOT_EMIT';
function mongoError(code, codeName, message = secret) {
  return Object.assign(new Error(message), { name: 'MongoServerError', code, codeName });
}
test('numeric MongoDB code, stage and public code name survive CLI reporting', async () => {
  const error = mongoError(13, 'Unauthorized');
  await assert.rejects(
    () =>
      atStage('insert:auth_users', () => {
        throw error;
      }),
    (caught) => caught === error,
  );
  const result = failure(error);
  assert.equal(result.code, 'ATLAS_OPERATION_FAILED');
  assert.equal(result.mongoCode, 13);
  assert.equal(result.mongoCodeName, 'Unauthorized');
  assert.equal(result.operation, 'insert:auth_users');
  assert.equal(result.messageIsNormalized, true);
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('known guard codes retain their existing identity', () => {
  const error = Object.assign(new Error(secret), { code: 'SOURCE_CHANGED' });
  assert.equal(failure(error).code, 'SOURCE_CHANGED');
  assert.equal(failure(error).mongoCode, null);
});
test('raw messages, nested errors, documents, stack traces and keys are never emitted', () => {
  const error = mongoError(11000, 'DuplicateKey', `duplicate key email: ${secret}`);
  error.stack = secret;
  error.errInfo = { password: secret };
  error.cause = new Error(secret);
  error.writeErrors = [{ message: secret }];
  const result = failure(error);
  assert.equal(result.mongoCode, 11000);
  assert.match(result.message, /duplicate value/);
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('command monitoring keeps only allowed operation metadata', async () => {
  const client = new EventEmitter();
  observe(client, 'target');
  const error = mongoError(251, 'NoSuchTransaction');
  client.emit('commandStarted', {
    requestId: 1,
    commandName: 'insert',
    command: {
      insert: 'auth_users',
      documents: [{ email: secret }],
      lsid: secret,
      autocommit: false,
    },
  });
  client.emit('commandFailed', { requestId: 1, failure: error });
  await assert.rejects(() =>
    atStage('insert:auth_users', async () => {
      throw error;
    }),
  );
  const result = failure(error);
  assert.deepEqual(result.mongoOperation, {
    scope: 'target',
    command: 'insert',
    collection: 'auth_users',
    inTransaction: true,
  });
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('unexpected collection names and driver messages are omitted', () => {
  const client = new EventEmitter();
  observe(client, 'source');
  const error = Object.assign(new Error(secret), { name: secret, codeName: 'unsafe/name' });
  client.emit('commandStarted', { requestId: 2, commandName: 'find', command: { find: secret } });
  client.emit('commandFailed', { requestId: 2, failure: error });
  const result = failure(error);
  assert.equal(result.mongoOperation.collection, null);
  assert.equal(result.mongoCodeName, null);
  assert.equal(result.errorType, 'Error');
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('outer stages preserve the innermost failing operation', async () => {
  const error = mongoError(50, 'MaxTimeMSExpired');
  await assert.rejects(() =>
    atStage('capture-target-after-insert', () =>
      atStage('read-target', () => {
        throw error;
      }),
    ),
  );
  assert.equal(failure(error).operation, 'read-target');
});
test('Atlas permission messages are normalized without resource or account details', () => {
  const error = mongoError(
    8000,
    'AtlasError',
    `user is not allowed to do action [insert] on [${secret}.]`,
  );
  const result = failure(error);
  assert.equal(result.message, 'Atlas denied action insert; resource details omitted.');
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('unsupported Atlas namespace length is normalized without the namespace', () => {
  const result = failure(
    mongoError(
      8000,
      'AtlasError',
      `Database name ${secret} is too long.  Max database name length is 38 bytes.`,
    ),
  );
  assert.equal(result.message, 'Database name exceeds the Atlas tier limit of 38 bytes.');
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('unknown commit outcome remains uncertain and does not trigger a retry', () => {
  const error = mongoError(50, 'MaxTimeMSExpired');
  error.errorLabels = ['UnknownTransactionCommitResult', secret];
  const result = failure(error);
  assert.deepEqual(result.errorLabels, ['UnknownTransactionCommitResult']);
  assert.equal(result.commitStatus, 'NOT_INFERRED_FROM_ERROR');
  assert.match(result.note, /No automatic retry/);
});
test('cleanup failures cannot replace the primary database exception', async () => {
  const primary = mongoError(13, 'Unauthorized');
  const secondary = new Error(secret);
  await atStage('insert:auth_users', async () => {
    try {
      throw primary;
    } finally {
      await cleanup(primary, [
        [
          'end-transfer-session',
          async () => {
            throw secondary;
          },
        ],
      ]);
    }
  }).catch((caught) => assert.equal(caught, primary));
  const result = failure(primary);
  assert.equal(result.mongoCode, 13);
  assert.equal(result.cleanupFailures.length, 1);
  assert.equal(result.cleanupFailures[0].operation, 'end-transfer-session');
  assert.equal(JSON.stringify(result).includes(secret), false);
});
test('all cleanup tasks run and the first cleanup error is retained without a primary', async () => {
  let secondRan = false;
  const first = new Error(secret);
  await assert.rejects(
    () =>
      cleanup(null, [
        [
          'close-source',
          async () => {
            throw first;
          },
        ],
        [
          'close-target',
          async () => {
            secondRan = true;
            throw new Error(secret);
          },
        ],
      ]),
    (error) => error === first,
  );
  assert.equal(secondRan, true);
  assert.equal(failure(first).operation, 'close-source');
  assert.equal(failure(first).cleanupFailures.length, 1);
});

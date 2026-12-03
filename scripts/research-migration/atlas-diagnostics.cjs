// Diagnostics contain public error metadata only. Never emit raw errors,
// commands, connection strings, documents, stack traces or server messages.
const { TRANSFER, TRANSIENT } = require('./atlas-policy.cjs');
const annotations = new WeakMap();
const collections = new Set([...TRANSFER, ...TRANSIENT, '_auth_development', '_auth_production']);
const commands = new Set([
  'hello',
  'find',
  'getMore',
  'listCollections',
  'listIndexes',
  'insert',
  'update',
  'delete',
  'findAndModify',
  'aggregate',
  'killCursors',
  'abortTransaction',
  'commitTransaction',
  'explain',
  'create',
  'createIndexes',
  'drop',
  'dropDatabase',
]);
const labels = new Set([
  'TransientTransactionError',
  'UnknownTransactionCommitResult',
  'RetryableWriteError',
  'NoWritesPerformed',
]);
const names = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'MongoServerError',
  'MongoBulkWriteError',
  'MongoWriteConcernError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoOperationTimeoutError',
  'MongoServerSelectionError',
  'MongoTransactionError',
  'MongoInvalidArgumentError',
  'MongoTopologyClosedError',
  'MongoNotConnectedError',
  'BSONError',
  'BSONVersionError',
  'AbortError',
]);
function metadata(error) {
  if (!error || typeof error !== 'object') return {};
  if (!annotations.has(error)) annotations.set(error, {});
  return annotations.get(error);
}
async function atStage(operation, work) {
  try {
    return await work();
  } catch (error) {
    const info = metadata(error);
    if (!info.operation) info.operation = operation;
    throw error;
  }
}
function observe(client, scope) {
  if (!['source', 'target'].includes(scope)) throw new Error('Invalid diagnostic scope.');
  const pending = new Map();
  client.on('commandStarted', (event) => {
    const collection = event.command[event.commandName];
    pending.set(event.requestId, {
      scope,
      command: commands.has(event.commandName) ? event.commandName : null,
      collection: collections.has(collection) ? collection : null,
      inTransaction: event.command.autocommit === false,
    });
  });
  client.on('commandSucceeded', (event) => pending.delete(event.requestId));
  client.on('commandFailed', (event) => {
    const command = pending.get(event.requestId);
    if (command) metadata(event.failure).mongoOperation = command;
    pending.delete(event.requestId);
  });
}
function safeMessage(error) {
  const messages = {
    2: 'MongoDB rejected an invalid argument.',
    13: 'MongoDB denied the operation; command details omitted.',
    20: 'Operation is illegal in this deployment or transaction context.',
    24: 'MongoDB could not acquire a required lock within the time limit.',
    26: 'Required MongoDB namespace was not found.',
    50: 'MongoDB operation exceeded its time limit.',
    72: 'MongoDB rejected operation options.',
    112: 'MongoDB detected a write conflict.',
    251: 'Transaction has been aborted or is no longer active.',
    263: 'Operation is not supported in a transaction.',
    11000: 'A unique index rejected a duplicate value; identifiers and values omitted.',
  };
  if (Number.isSafeInteger(error?.code) && Object.hasOwn(messages, error.code))
    return messages[error.code];
  if (error?.code === 8000) {
    const denied = /user is not allowed to do action \[([A-Za-z]+)\]/.exec(
      String(error.message ?? ''),
    );
    if (denied && commands.has(denied[1]))
      return `Atlas denied action ${denied[1]}; resource details omitted.`;
    if (/Max database name length is 38 bytes\./.test(String(error.message ?? '')))
      return 'Database name exceeds the Atlas tier limit of 38 bytes.';
    return 'Atlas rejected the operation; raw server details omitted.';
  }
  return 'Operation failed; raw exception details omitted to protect private data.';
}
function details(error) {
  const info = metadata(error);
  return {
    operation:
      typeof info.operation === 'string' && /^(?:[a-z-]+)(?::[a-z_]+)?$/.test(info.operation)
        ? info.operation
        : null,
    errorType: names.has(error?.name) ? error.name : 'Error',
    mongoCode: Number.isSafeInteger(error?.code) ? error.code : null,
    mongoCodeName:
      typeof error?.codeName === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(error.codeName)
        ? error.codeName
        : null,
    errorLabels: [...(error?.errorLabels ?? [])].filter((label) => labels.has(label)),
    mongoOperation: info.mongoOperation ?? null,
    message: safeMessage(error),
    messageIsNormalized: true,
  };
}
function failure(error) {
  const info = metadata(error);
  return {
    failed: true,
    code:
      typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code)
        ? error.code
        : 'ATLAS_OPERATION_FAILED',
    ...details(error),
    cleanupFailures: (info.cleanup ?? []).map(details),
    commitStatus: 'NOT_INFERRED_FROM_ERROR',
    note: 'No automatic retry. Preserve private outputs and reconcile any prepared receipt before another attempt.',
  };
}
async function cleanup(primary, tasks) {
  let first = primary;
  for (const [operation, work] of tasks) {
    try {
      await atStage(operation, work);
    } catch (error) {
      if (!first) first = error;
      else if (first !== error) {
        const info = metadata(first);
        (info.cleanup ??= []).push(error);
      }
    }
  }
  if (!primary && first) throw first;
}
module.exports = { atStage, observe, failure, cleanup };

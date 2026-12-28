import type { ClientSession } from 'mongoose';

// Advisory signals only. A failed/uncertain commit never releases callbacks.
const attempts = new WeakMap<ClientSession, Map<string, () => void>>();
export function beginCommitScope(session: ClientSession) {
  attempts.set(session, new Map());
}
export function afterConfirmedCommit(session: ClientSession, key: string, signal: () => void) {
  const pending = attempts.get(session);
  if (!session.inTransaction() || !pending)
    throw new Error('Event publishing requires a managed business transaction.');
  pending.set(key, signal);
}
export function requireCommitScope(session: ClientSession) {
  if (!session.inTransaction() || !attempts.has(session))
    throw new Error('Event publishing requires a managed business transaction.');
}
export function finishCommitScope(session: ClientSession, committed: boolean) {
  const pending = attempts.get(session);
  attempts.delete(session);
  if (committed)
    for (const signal of pending?.values() ?? []) {
      try {
        signal();
      } catch {
        // Business commit is already confirmed. Indexed recovery remains authoritative.
      }
    }
}

// Activity ownership contracts. Physical activation is guarded by ResearchPersistenceModule
// and remains exclusive to owned disposable tests until Mission 3 integration.
export const ACTIVITY_OWNERSHIP_CONTRACTS = Object.freeze({
  focus_sessions: {
    required: ['userId', 'workspaceId'],
    indexes: [
      { key: { sessionId: 1 }, unique: true },
      { key: { userId: 1 }, unique: true, partialFilterExpression: { activeSlot: 'workspace' } },
      { key: { userId: 1, workspaceId: 1, endedAt: -1, sessionId: 1 } },
    ],
    activation:
      'Mission 2: lifecycle, leases, task application, historical guards and restore must all pass ownership first.',
  },
  xp_transactions: {
    required: ['userId', 'workspaceId'],
    indexes: [{ key: { userId: 1, workspaceId: 1, sourceType: 1, sourceId: 1 }, unique: true }],
    activation:
      'Mission 2: preserve immutable receipt/idempotency semantics and task completion transaction.',
  },
  daily_activity: {
    required: ['userId', 'workspaceId'],
    indexes: [{ key: { userId: 1, workspaceId: 1, date: 1 }, unique: true }],
    activation: 'Mission 2: scope events/streaks without rebucketing historical dates.',
  },
  achievements: {
    required: ['userId', 'workspaceId'],
    indexes: [{ key: { userId: 1, workspaceId: 1, code: 1 }, unique: true }],
    activation:
      'Mission 2: isolate evaluation and evidence; Mission 3: authorized journey initialization.',
  },
});

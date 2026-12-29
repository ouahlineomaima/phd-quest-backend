export interface RealtimeOptions {
  enabled: boolean;
  maxConnections: number;
  sessionAttempts: number;
  ipAttempts: number;
}
export const REALTIME_LIMITS = Object.freeze({
  retentionMs: 7 * 86400000,
  batch: 25,
  concurrentReads: 2,
  pollMs: 2000,
  heartbeatMs: 15000,
  recheckMs: 20000,
  leaseMs: 30000,
  queueBytes: 64 * 1024,
  frameBytes: 16 * 1024,
  drainMs: 5000,
});
export function realtimeSettings(env: Record<string, unknown>): RealtimeOptions {
  if (
    env.REALTIME_ENABLED !== undefined &&
    env.REALTIME_ENABLED !== 'true' &&
    env.REALTIME_ENABLED !== 'false'
  )
    throw new Error('Invalid REALTIME_ENABLED.');
  const integer = (name: string, fallback: number, max: number) => {
    const raw = env[name] ?? String(fallback);
    if (typeof raw !== 'string' || !/^[1-9][0-9]*$/.test(raw) || Number(raw) > max)
      throw new Error('Invalid real-time capacity configuration.');
    return Number(raw);
  };
  return {
    enabled: env.REALTIME_ENABLED === 'true',
    maxConnections: integer('REALTIME_MAX_CONNECTIONS', 16, 64),
    sessionAttempts: integer('REALTIME_SESSION_ATTEMPTS', 12, 60),
    ipAttempts: integer('REALTIME_IP_ATTEMPTS', 60, 300),
  };
}

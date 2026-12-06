import { researchPublicRecord } from '../../../../database/research-scope';
import type { FocusSession } from '../../persistence/interfaces/focus-session.interface';
import { FocusState, FocusKind } from '../../persistence/enums/focus.enums';
import { breakProjection, standaloneBreak } from './focus-break';

// A running interval remains authoritative while clients are absent or disconnected.
// Legacy lease metadata is retained for compatibility and never expires a session.
export function measuredMilliseconds(row: FocusSession, now: Date): number {
  const confirmed = row.confirmedMilliseconds ?? row.focusedSeconds * 1000;
  const extra =
    row.state === FocusState.Running && row.intervalStartedAt
      ? Math.max(0, now.getTime() - row.intervalStartedAt.getTime())
      : 0;
  return row.kind === FocusKind.Break && row.breakPolicy === 'target'
    ? Math.min(row.targetSeconds! * 1000, confirmed + extra)
    : confirmed + extra;
}
export function sessionView(row: FocusSession, now: Date) {
  const standalone = standaloneBreak(row);
  return {
    ...researchPublicRecord(row),
    recovered: !!row.recovered,
    elapsedMilliseconds: measuredMilliseconds(row, now),
    serverNow: now.toISOString(),
    leaseUntil: row.leaseUntil ?? null,
    ...(row.break ? { break: breakProjection(row.break, now) } : {}),
    ...(standalone ? { standaloneBreak: breakProjection(standalone, now) } : {}),
  };
}

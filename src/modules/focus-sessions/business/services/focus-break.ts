import type {
  FocusBreak,
  FocusSession,
} from '../../persistence/interfaces/focus-session.interface';
import { FocusState, FocusKind } from '../../persistence/enums/focus.enums';
export function breakMilliseconds(value: FocusBreak, now: Date) {
  const extra =
    value.state === FocusState.Running && value.intervalStartedAt
      ? Math.max(0, now.getTime() - value.intervalStartedAt.getTime())
      : 0;
  return Math.min(value.targetSeconds * 1000, value.confirmedMilliseconds + extra);
}
export function completedBreak(value: FocusBreak, now: Date): FocusBreak | null {
  if (
    value.state !== FocusState.Running ||
    breakMilliseconds(value, now) < value.targetSeconds * 1000
  )
    return null;
  const endedAt = new Date(
    value.intervalStartedAt!.getTime() + value.targetSeconds * 1000 - value.confirmedMilliseconds,
  );
  return {
    ...value,
    state: FocusState.Stopped,
    confirmedMilliseconds: value.targetSeconds * 1000,
    intervalStartedAt: null,
    endedAt,
    lastChangedAt: endedAt,
  };
}
export function standaloneBreak(row: FocusSession): FocusBreak | null {
  return row.kind === FocusKind.Break && row.breakPolicy === 'target' && row.state
    ? {
        breakId: row.sessionId,
        policy: 'target',
        targetSeconds: row.targetSeconds!,
        state: row.state,
        startedAt: row.startedAt,
        endedAt: row.endedAt,
        confirmedMilliseconds: row.confirmedMilliseconds ?? 0,
        intervalStartedAt: row.intervalStartedAt ?? null,
        lastChangedAt: row.lastHeartbeatAt ?? row.startedAt,
        ...(row.breakNotifiedAt ? { notifiedAt: row.breakNotifiedAt } : {}),
      }
    : null;
}
export function freezeBreak(value: FocusBreak, at: Date): FocusBreak {
  if (value.state === FocusState.Stopped) return value;
  return (
    completedBreak(value, at) ?? {
      ...value,
      state: FocusState.Paused,
      confirmedMilliseconds: breakMilliseconds(value, at),
      intervalStartedAt: null,
      lastChangedAt: at,
    }
  );
}
export function breakProjection(value: FocusBreak, now: Date) {
  const finished = completedBreak(value, now);
  const view = finished ?? value;
  return {
    ...view,
    elapsedMilliseconds: breakMilliseconds(value, now),
    needsFinalization: !!finished,
  };
}

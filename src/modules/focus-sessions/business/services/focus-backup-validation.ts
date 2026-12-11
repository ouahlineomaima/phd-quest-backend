import { BadRequestException } from '@nestjs/common';
import type { BackupRecords } from '../../../backup/persistence/interfaces/backup.interface';
import { FocusMode, FocusKind, FocusState } from '../../persistence/enums/focus.enums';
import { validateFocus } from './focus-validation';
import { FocusCompletion } from '../../persistence/enums/focus.enums';

export function validateTimerBackup(row: BackupRecords['focusSessions'], end: string) {
  const fail = () => {
    throw new BadRequestException({
      code: 'INVALID_BACKUP',
      message: 'Invalid focus timer state or timing history.',
    });
  };
  const uuid = (value: unknown) =>
    typeof value === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
  const date = (value: unknown) =>
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
  const start = Date.parse(row.startedAt),
    heartbeat = Date.parse(row.lastHeartbeatAt ?? '');
  validateFocus(
    {
      sessionId: row.sessionId,
      mode: row.mode,
      targetSeconds: row.targetSeconds,
      taskRef: row.taskRef,
      startedAt: new Date(Date.parse(end) - 1000).toISOString(),
      endedAt: end,
      focusedSeconds: 1,
      completionType: FocusCompletion.StoppedEarly,
    },
    new Date(end),
  );
  if (
    !Object.values(FocusState).includes(row.state!) ||
    !Object.values(FocusKind).includes(row.kind!) ||
    !Number.isSafeInteger(row.confirmedMilliseconds) ||
    row.confirmedMilliseconds! < 0 ||
    (row.timerPolicy === undefined &&
      row.confirmedMilliseconds! > (row.targetSeconds ?? 604800) * 1000) ||
    row.focusedSeconds !== Math.floor(row.confirmedMilliseconds! / 1000) ||
    row.confirmedMilliseconds! > Date.parse(row.endedAt ?? end) - start ||
    row.confirmedMilliseconds! > heartbeat - start ||
    !date(row.lastHeartbeatAt) ||
    heartbeat < start ||
    heartbeat > Date.parse(end) ||
    typeof row.recovered !== 'boolean' ||
    !Number.isSafeInteger(row.heartbeatSequence) ||
    row.heartbeatSequence! < 0
  )
    fail();
  const running = row.state === FocusState.Running,
    stopped = row.state === FocusState.Stopped;
  if (
    row.kind === FocusKind.Break &&
    (row.mode !== FocusMode.Countdown ||
      ![300, 900].includes(row.targetSeconds!) ||
      row.taskRef ||
      row.appliedAt ||
      row.effectiveSeconds !== undefined)
  )
    fail();
  if (
    (stopped
      ? row.activeSlot !== undefined || !date(row.endedAt)
      : row.activeSlot !== 'workspace' || row.endedAt !== null) ||
    (!stopped &&
      (row.appliedAt || row.effectiveSeconds !== undefined || row.completionType !== null))
  )
    fail();
  if (running) {
    if (
      !(row.timerPolicy === 'manual' && row.ownerId === null && row.ownerToken === null) &&
      (!uuid(row.ownerId) || !uuid(row.ownerToken))
    )
      fail();
    if (row.intervalStartedAt !== row.lastHeartbeatAt || !date(row.intervalStartedAt)) fail();
    if (row.timerPolicy === 'manual') {
      if (row.leaseUntil !== null || row.activityUntil !== null) fail();
    } else {
      // Validate historical metadata without using it to expire live sessions.
      const legacyActivityWindow =
        row.kind === FocusKind.Break ? row.targetSeconds! * 1000 + 45000 : 300000;
      if (
        !date(row.leaseUntil) ||
        Date.parse(row.leaseUntil!) !== heartbeat + 45000 ||
        !date(row.activityUntil) ||
        Date.parse(row.activityUntil!) < heartbeat ||
        Date.parse(row.activityUntil!) > heartbeat + legacyActivityWindow
      )
        fail();
    }
  } else if (
    row.ownerId !== null ||
    row.ownerToken !== null ||
    row.intervalStartedAt !== null ||
    row.leaseUntil !== null ||
    row.activityUntil !== null ||
    row.heartbeatSequence !== 0
  )
    fail();
  if (
    stopped &&
    row.completionType !==
      (row.mode === FocusMode.Countdown &&
      (row.timerPolicy === 'manual'
        ? row.focusedSeconds >= row.targetSeconds!
        : row.focusedSeconds === row.targetSeconds)
        ? FocusCompletion.TargetReached
        : FocusCompletion.StoppedEarly)
  )
    fail();
  if (
    row.breakPolicy !== undefined &&
    (row.breakPolicy !== 'target' ||
      row.kind !== FocusKind.Break ||
      row.timerPolicy !== 'manual' ||
      row.confirmedMilliseconds! > row.targetSeconds! * 1000)
  )
    fail();
  if (
    row.breakNotifiedAt !== undefined &&
    (!row.breakPolicy ||
      !stopped ||
      !date(row.breakNotifiedAt) ||
      row.breakNotifiedAt < row.endedAt! ||
      row.breakNotifiedAt > end)
  )
    fail();
  if (row.break !== undefined) {
    const value = row.break;
    const required = [
      'breakId',
      'policy',
      'targetSeconds',
      'state',
      'startedAt',
      'endedAt',
      'confirmedMilliseconds',
      'intervalStartedAt',
      'lastChangedAt',
    ];
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      required.some((key) => !Object.hasOwn(value, key)) ||
      Object.keys(value).some((key) => ![...required, 'notifiedAt'].includes(key))
    )
      fail();
    if (
      row.kind !== FocusKind.Focus ||
      row.breakPolicy !== undefined ||
      !uuid(value.breakId) ||
      value.policy !== 'target' ||
      ![300, 900].includes(value.targetSeconds) ||
      !Object.values(FocusState).includes(value.state)
    )
      fail();
    if (
      !date(value.startedAt) ||
      !date(value.lastChangedAt) ||
      value.startedAt < row.startedAt ||
      value.lastChangedAt < value.startedAt ||
      value.lastChangedAt > end ||
      (row.endedAt && value.lastChangedAt > row.endedAt)
    )
      fail();
    if (
      !Number.isSafeInteger(value.confirmedMilliseconds) ||
      value.confirmedMilliseconds < 0 ||
      value.confirmedMilliseconds > value.targetSeconds * 1000 ||
      value.confirmedMilliseconds > Date.parse(value.lastChangedAt) - Date.parse(value.startedAt)
    )
      fail();
    if (value.state === FocusState.Stopped) {
      if (
        !date(value.endedAt) ||
        value.endedAt !== value.lastChangedAt ||
        value.intervalStartedAt !== null
      )
        fail();
    } else {
      if (
        row.state !== FocusState.Paused ||
        value.endedAt !== null ||
        value.confirmedMilliseconds >= value.targetSeconds * 1000
      )
        fail();
      if (
        value.state === FocusState.Running
          ? !date(value.intervalStartedAt) || value.intervalStartedAt !== value.lastChangedAt
          : value.intervalStartedAt !== null
      )
        fail();
    }
    if (
      value.notifiedAt !== undefined &&
      (value.state !== FocusState.Stopped ||
        !date(value.notifiedAt) ||
        value.notifiedAt < value.endedAt! ||
        value.notifiedAt > end)
    )
      fail();
  }
}

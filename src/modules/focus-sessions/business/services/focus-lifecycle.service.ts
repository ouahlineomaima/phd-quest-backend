import { mongo } from 'mongoose';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { ApplicationClock } from '../../../../common/application-clock';

import { assertEditVersion } from '../../../../database/edit-version';
import { FocusSessionsRepository } from '../../persistence/repositories/focus-sessions.repository';
import {
  FocusCompletion,
  FocusKind,
  FocusMode,
  FocusState,
} from '../../persistence/enums/focus.enums';
import { FocusHeartbeatDto, StartFocusDto } from '../../api/dtos/focus-lifecycle.dto';
import { measuredMilliseconds, sessionView } from './focus-lifecycle';
import { validateFocus } from './focus-validation';
import { breakMilliseconds, completedBreak, standaloneBreak } from './focus-break';
import type { FocusBreak } from '../../persistence/interfaces/focus-session.interface';

@Injectable()
export class FocusLifecycleService {
  constructor(
    private readonly repository: FocusSessionsRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
  ) {}
  private async record(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const row = await this.repository.editable(id, session, research);
    if (!row || !row.state) throw new NotFoundException('Active timer session not found.');
    return row;
  }
  current(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.connection.transaction(
      async (s) => {
        const row = await this.repository.current(s, research);
        return row ? sessionView(row, this.clock.now()) : null;
      },
      { readConcern: { level: 'snapshot' } },
    );
  }
  start(input: StartFocusDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const now = this.clock.now();
    // Reuse the established mode, task-reference, date and target validation.
    validateFocus(
      {
        sessionId: input.sessionId,
        mode: input.mode,
        targetSeconds: input.targetSeconds,
        taskRef: input.taskRef,
        startedAt: new Date(now.getTime() - 1000).toISOString(),
        endedAt: now.toISOString(),
        focusedSeconds: 1,
        completionType: FocusCompletion.StoppedEarly,
      },
      now,
    );
    if (
      input.kind === FocusKind.Break &&
      (input.mode !== FocusMode.Countdown ||
        ![300, 900].includes(input.targetSeconds!) ||
        input.taskRef)
    )
      throw new BadRequestException('Breaks are standalone five- or fifteen-minute countdowns.');
    return this.writes
      .run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
        const existing = await this.repository.editable(input.sessionId, s, research);
        if (existing) {
          if (
            existing.ownerId === input.ownerId &&
            existing.state !== FocusState.Stopped &&
            existing.taskRef === input.taskRef &&
            existing.mode === input.mode &&
            existing.kind === input.kind &&
            existing.targetSeconds === input.targetSeconds
          )
            return sessionView(existing, this.clock.now());
          throw new ConflictException('This session identity has already been used.');
        }
        if (await this.repository.hasActiveForUser(s, research))
          throw new ConflictException(
            'A running or paused timer already exists. Open Focus to resume or stop it.',
          );
        const task = input.taskRef ? await this.repository.task(input.taskRef, s, research) : null;
        if (input.taskRef && !task)
          throw new BadRequestException('The selected weekly task is unavailable.');
        const at = this.clock.now();
        const row = await this.repository.insert(
          {
            sessionId: input.sessionId,
            mode: input.mode,
            targetSeconds: input.targetSeconds,
            taskRef: input.taskRef,
            taskTitle: task?.title ?? null,
            kind: input.kind,
            ...(input.kind === FocusKind.Break ? { breakPolicy: 'target' } : {}),
            state: FocusState.Running,
            activeSlot: 'workspace',
            startedAt: at,
            endedAt: null,
            focusedSeconds: 0,
            completionType: null,
            appliedAt: null,
            appliedMinutes: 0,
            confirmedMilliseconds: 0,
            intervalStartedAt: at,
            lastHeartbeatAt: at,
            leaseUntil: null,
            activityUntil: null,
            ownerId: input.ownerId,
            ownerToken: randomUUID(),
            heartbeatSequence: 0,
            editVersion: randomUUID(),
            recovered: false,
            timerPolicy: 'manual',
          },
          s,
          research,
        );
        return sessionView(row, at);
      })
      .catch((error: unknown) => {
        if (error instanceof mongo.MongoServerError && error.code === 11000)
          throw new ConflictException('A focus identity or active timer slot is unavailable.');
        throw error;
      });
  }
  command(
    id: string,
    action: 'pause' | 'resume' | 'stop' | 'claim' | 'reconcile' | 'discard',
    version?: string,
    ownerId?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
      const row = await this.record(id, s, research);
      const now = new Date(
        Math.max(
          this.clock.now().getTime(),
          row.lastHeartbeatAt?.getTime() ?? row.startedAt.getTime(),
          row.break?.lastChangedAt.getTime() ?? 0,
        ),
      );
      const automatic = standaloneBreak(row);
      const standaloneEnd = automatic && completedBreak(automatic, now);
      if (standaloneEnd) {
        assertEditVersion(row, version);
        const saved = await this.repository.updateLifecycle(
          row,
          {
            state: FocusState.Stopped,
            confirmedMilliseconds: standaloneEnd.confirmedMilliseconds,
            focusedSeconds: row.targetSeconds!,
            intervalStartedAt: null,
            lastHeartbeatAt: standaloneEnd.endedAt,
            endedAt: standaloneEnd.endedAt,
            completionType: FocusCompletion.TargetReached,
            ownerId: null,
            ownerToken: null,
            heartbeatSequence: 0,
            leaseUntil: null,
            activityUntil: null,
          },
          s,
          true,
          research,
        );
        if (!saved) throw new ConflictException('The break changed.');
        return sessionView(saved, now);
      }
      const finishedBreak = row.break && completedBreak(row.break, now);
      if (
        row.break &&
        row.break.state !== FocusState.Stopped &&
        !finishedBreak &&
        action !== 'reconcile'
      )
        throw new ConflictException('End the break before changing Focus.');
      if (action === 'reconcile' && finishedBreak) {
        assertEditVersion(row, version);
        const saved = await this.repository.updateLifecycle(
          row,
          { break: finishedBreak },
          s,
          false,
          research,
        );
        if (!saved) throw new ConflictException('The break changed.');
        return sessionView(saved, now);
      }
      if (action === 'discard' && row.appliedAt)
        throw new ConflictException('Applied time cannot be discarded.');
      if (action === 'discard' && row.state === FocusState.Stopped) {
        if (row.discardedAt) return sessionView(row, now);
        assertEditVersion(row, version);
        const saved = await this.repository.updateLifecycle(
          row,
          { discardedAt: now },
          s,
          false,
          research,
        );
        if (!saved) throw new ConflictException('The timer changed.');
        return sessionView(saved, now);
      }
      if (row.state === FocusState.Stopped) {
        if (action === 'stop' || (action === 'reconcile' && row.breakPolicy === 'target'))
          return sessionView(row, now);
        throw new ConflictException('A stopped session cannot resume or accept activity.');
      }
      if (action === 'pause' && row.state === FocusState.Paused && !finishedBreak)
        return sessionView(row, now);
      assertEditVersion(row, version);
      const milliseconds = measuredMilliseconds(row, now);
      // Synchronization never changes lifecycle, including legacy records with expired leases.
      if (action === 'reconcile') return sessionView(row, now);
      if (action === 'claim' && row.state !== FocusState.Running)
        throw new ConflictException('Only a running timer can transfer ownership.');
      if ((action === 'resume' || action === 'claim') && !ownerId)
        throw new BadRequestException('A tab identity is required.');
      if (action === 'resume' && row.state === FocusState.Running)
        throw new ConflictException('This timer is already running.');
      const running = action === 'resume' || action === 'claim';
      const stopped = action === 'stop' || action === 'discard';
      const fields = {
        ...(finishedBreak ? { break: finishedBreak } : {}),
        state: stopped ? FocusState.Stopped : running ? FocusState.Running : FocusState.Paused,
        confirmedMilliseconds: milliseconds,
        focusedSeconds: Math.floor(milliseconds / 1000),
        intervalStartedAt: running ? now : null,
        lastHeartbeatAt: now,
        leaseUntil: null,
        activityUntil: null,
        ownerId: running ? ownerId : null,
        ownerToken: running ? randomUUID() : null,
        heartbeatSequence: 0,
        recovered: running ? false : !!row.recovered,
        timerPolicy: 'manual',
        ...(action === 'discard' ? { discardedAt: now } : {}),
        endedAt: stopped ? now : null,
        completionType: stopped
          ? row.mode === FocusMode.Countdown && milliseconds >= row.targetSeconds! * 1000
            ? FocusCompletion.TargetReached
            : FocusCompletion.StoppedEarly
          : null,
      };
      const saved = await this.repository.updateLifecycle(row, fields, s, stopped, research);
      if (!saved) throw new ConflictException('The timer changed. Reload before trying again.');
      return sessionView(saved, now);
    });
  }
  startBreak(
    id: string,
    breakId: string,
    targetSeconds: number,
    version: string | undefined,
    research: ResearchContext,
  ) {
    if (![300, 900].includes(targetSeconds))
      throw new BadRequestException('Choose a five- or fifteen-minute break.');
    return this.writes.run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
      const row = await this.record(id, s, research);
      if (row.break?.breakId === breakId) {
        if (row.break.targetSeconds !== targetSeconds)
          throw new ConflictException('This break identity has different settings.');
        return sessionView(row, this.clock.now());
      }
      assertEditVersion(row, version);
      if (
        row.kind !== FocusKind.Focus ||
        row.state === FocusState.Stopped ||
        row.appliedAt ||
        row.discardedAt
      )
        throw new ConflictException('A break requires an unfinished Focus session.');
      if (row.break && row.break.state !== FocusState.Stopped)
        throw new ConflictException('End the current break before starting another.');
      const now = new Date(
        Math.max(
          this.clock.now().getTime(),
          row.lastHeartbeatAt?.getTime() ?? 0,
          row.break?.lastChangedAt.getTime() ?? 0,
        ),
      );
      const milliseconds = measuredMilliseconds(row, now);
      const value: FocusBreak = {
        breakId,
        policy: 'target',
        targetSeconds,
        state: FocusState.Running,
        startedAt: now,
        endedAt: null,
        confirmedMilliseconds: 0,
        intervalStartedAt: now,
        lastChangedAt: now,
      };
      const saved = await this.repository.updateLifecycle(
        row,
        {
          state: FocusState.Paused,
          confirmedMilliseconds: milliseconds,
          focusedSeconds: Math.floor(milliseconds / 1000),
          intervalStartedAt: null,
          lastHeartbeatAt: now,
          ownerId: null,
          ownerToken: null,
          leaseUntil: null,
          activityUntil: null,
          heartbeatSequence: 0,
          timerPolicy: 'manual',
          break: value,
        },
        s,
        false,
        research,
      );
      if (!saved) throw new ConflictException('Focus changed.');
      return sessionView(saved, now);
    });
  }
  breakCommand(
    id: string,
    breakId: string,
    action: 'pause' | 'resume' | 'end' | 'reconcile',
    version: string | undefined,
    research: ResearchContext,
  ) {
    return this.writes.run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
      const row = await this.record(id, s, research),
        value = row.break;
      if (!value || value.breakId !== breakId)
        throw new ConflictException('This break has been replaced. Reload the current timer.');
      if (value.state === FocusState.Stopped && (action === 'end' || action === 'reconcile'))
        return sessionView(row, this.clock.now());
      assertEditVersion(row, version);
      if (action === 'reconcile' && !completedBreak(value, this.clock.now()))
        return sessionView(row, this.clock.now());
      if (row.state !== FocusState.Paused || value.state === FocusState.Stopped)
        throw new ConflictException('This break cannot accept that action.');
      if (action === 'resume' && value.state !== FocusState.Paused)
        throw new ConflictException('The break is already running.');
      const now = new Date(Math.max(this.clock.now().getTime(), value.lastChangedAt.getTime()));
      const expired = completedBreak(value, now),
        milliseconds = breakMilliseconds(value, now);
      const next: FocusBreak = expired ?? {
        ...value,
        state:
          action === 'end'
            ? FocusState.Stopped
            : action === 'resume'
              ? FocusState.Running
              : FocusState.Paused,
        confirmedMilliseconds: milliseconds,
        intervalStartedAt: action === 'resume' ? now : null,
        endedAt: action === 'end' ? now : null,
        lastChangedAt: now,
      };
      const saved = await this.repository.updateLifecycle(row, { break: next }, s, false, research);
      if (!saved) throw new ConflictException('The break changed.');
      return sessionView(saved, now);
    });
  }
  claimBreakNotice(
    id: string,
    breakId: string,
    version: string | undefined,
    research: ResearchContext,
  ) {
    return this.writes.run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
      const row = await this.record(id, s, research),
        value = row.break ?? standaloneBreak(row);
      if (!value || value.breakId !== breakId || value.state !== FocusState.Stopped)
        throw new ConflictException('The completed break is unavailable.');
      if (value.notifiedAt) return { session: sessionView(row, this.clock.now()), announce: false };
      assertEditVersion(row, version);
      const now = new Date(Math.max(this.clock.now().getTime(), value.endedAt!.getTime()));
      const fields = row.break
        ? { break: { ...row.break, notifiedAt: now } }
        : { breakNotifiedAt: now };
      const saved = await this.repository.updateLifecycle(row, fields, s, false, research);
      if (!saved) throw new ConflictException('The break changed.');
      return { session: sessionView(saved, now), announce: true };
    });
  }
  heartbeat(
    id: string,
    input: FocusHeartbeatDto,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.FOCUS_MANAGE], async (s) => {
      const row = await this.record(id, s, research);
      const now = new Date(
        Math.max(
          this.clock.now().getTime(),
          row.lastHeartbeatAt?.getTime() ?? row.startedAt.getTime(),
        ),
      );
      if (
        row.state !== FocusState.Running ||
        row.ownerId !== input.ownerId ||
        row.ownerToken !== input.ownerToken ||
        input.sequence !== (row.heartbeatSequence ?? 0) + 1
      )
        throw new ConflictException(
          'Timer activity is stale. Reload the current session before synchronizing.',
        );
      const milliseconds = measuredMilliseconds(row, now);
      const saved = await this.repository.heartbeat(
        id,
        {
          confirmedMilliseconds: milliseconds,
          focusedSeconds: Math.floor(milliseconds / 1000),
          intervalStartedAt: now,
          lastHeartbeatAt: now,
          leaseUntil: null,
          heartbeatSequence: input.sequence,
          activityUntil: null,
          timerPolicy: 'manual',
        },
        s,
        research,
      );
      if (!saved) throw new ConflictException('Timer activity could not be confirmed.');
      return sessionView(saved, now);
    });
  }
}

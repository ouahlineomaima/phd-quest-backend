import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { LinkedTaskState } from '../../../goals/persistence/interfaces/goal.interface';
import { MeetingResponse, MeetingListResponse } from '../../api/dtos/meeting-response.dto';
import { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import {
  definedFields as defined,
  recordResponse as response,
} from '../../../../common/record-fields';
import { resolveCheckpoint } from '../../../roadmap/business/services/checkpoint-identity';
import { MeetingChanges } from '../../persistence/repositories/meetings.repository';
import { CheckpointReference } from '../../persistence/interfaces/meeting.interface';
import {
  SupervisorRole,
  MeetingType,
  MeetingActionStatus,
} from '../../persistence/enums/meeting.enums';
import { assertEditVersion, editVersion } from '../../../../database/edit-version';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { captureLevelId } from '../../../roadmap/persistence/repositories/checkpoint-references';
import { ClientSession, Connection, Types } from 'mongoose';

import { ApplicationClock } from '../../../../common/application-clock';
import { calendarOrdinal } from '../../../../common/calendar';
import {
  MeetingActionsRecord,
  MeetingsRepository,
} from '../../persistence/repositories/meetings.repository';
import { MeetingAction, MeetingRecord } from '../../persistence/interfaces/meeting.interface';
import {
  ActionFieldsDto,
  ActionFilterDto,
  CreateMeetingDto,
  CreateSupervisorDto,
  MeetingFieldsDto,
  MeetingFilterDto,
  SupervisorFieldsDto,
} from '../../api/dtos/meeting.dto';
import { RECORD_ID, TASK_REFERENCE } from '../../persistence/enums/meeting.enums';
import { meetingInstant, meetingLocalTime, meetingTimeLabel } from './meeting-time';
export function validTaskReferences(ids: string[]) {
  if (
    !Array.isArray(ids) ||
    ids.length > 200 ||
    new Set(ids).size !== ids.length ||
    ids.some(
      (id) =>
        typeof id !== 'string' ||
        !TASK_REFERENCE.test(id) ||
        calendarOrdinal(id.split(':')[0]) === null ||
        new Date(id.split(':')[0] + 'T12:00:00Z').getUTCDay() !== 0,
    )
  )
    throw new BadRequestException('Use unique, valid Sunday weekId:taskId references.');
}
export function linkedProgress(tasks: { status: TaskStatus }[], total: number) {
  const completed = tasks.filter((t) => t.status === TaskStatus.Completed).length;
  return {
    completed,
    total: tasks.length,
    linked: total,
    missing: total - tasks.length,
    percentage: tasks.length ? Math.round((completed / tasks.length) * 100) : null,
  };
}
function required(input: object, fields: string[]) {
  for (const field of fields)
    if (!(input as Record<string, unknown>)[field])
      throw new BadRequestException(`${field} is required.`);
}
// ES2023 DTO instances include unset class fields. They must never overwrite saved
// note sections or action defaults when handling a partial update.
@Injectable()
export class MeetingsService {
  constructor(
    private readonly repository: MeetingsRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
  ) {}
  private read<T>(
    work: (session: ClientSession) => Promise<T>,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.connection.transaction(work, { readConcern: { level: 'snapshot' } });
  }
  private id(value: string) {
    if (!RECORD_ID.test(value)) throw new BadRequestException('Invalid record ID.');
    return value;
  }
  private async meeting(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const row = await this.repository.meeting(this.id(id), session, research);
    if (!row) throw new NotFoundException('Meeting not found.');
    return row;
  }
  private async supervisor(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const row = await this.repository.supervisor(this.id(id), session, research);
    if (!row) throw new NotFoundException('Supervisor not found.');
    return row;
  }
  private editable(record: { archivedAt: Date | null }) {
    if (record.archivedAt)
      throw new ConflictException(
        'Archived records are preserved in history and cannot be edited.',
      );
  }
  private fields(input: MeetingFieldsDto, old?: MeetingRecord): MeetingChanges {
    const { scheduledLocal, scheduledAt, notes, ...fields } = defined(input);
    if (scheduledLocal !== undefined && scheduledAt !== undefined)
      throw new BadRequestException('Supply scheduledLocal or scheduledAt, not both.');
    return {
      ...fields,
      ...(scheduledLocal !== undefined
        ? { scheduledAt: meetingInstant(scheduledLocal, this.clock.timezone) }
        : scheduledAt !== undefined
          ? { scheduledAt: new Date(scheduledAt) }
          : {}),
      ...(notes
        ? {
            notes: {
              agenda: '',
              discussion: '',
              feedback: '',
              decisions: '',
              ...old?.notes,
              ...defined(notes),
            },
          }
        : {}),
    };
  }
  async supervisors(archived?: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return (await this.repository.listSupervisors(archived, research)).map((row) => response(row));
  }
  createSupervisor(input: CreateSupervisorDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    required(input, ['name']);
    return this.writes.run(research, [WorkspacePermission.SUPERVISOR_MANAGE], async (session) => {
      return response(
        await this.repository.createSupervisor(
          { ...input, role: input.role ?? SupervisorRole.Primary },
          session,
          research,
        ),
      );
    });
  }
  editSupervisor(
    id: string,
    input: SupervisorFieldsDto,
    version?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.SUPERVISOR_MANAGE], async (session) => {
      const old = await this.supervisor(id, session, research);
      assertEditVersion(old, version);
      this.editable(old);
      const row = await this.repository.updateSupervisor(old, defined(input), session, research);
      return response(row);
    });
  }
  archiveSupervisor(
    id: string,
    version?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.SUPERVISOR_MANAGE], async (session) => {
      const old = await this.supervisor(id, session, research);
      assertEditVersion(old, version);
      if (old.archivedAt) return response(old);
      const row = await this.repository.updateSupervisor(
        old,
        { archivedAt: this.clock.now() },
        session,
        research,
      );
      return response(row);
    });
  }
  private async references(
    input: MeetingFieldsDto,
    session: ClientSession,
    previous?: MeetingRecord,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (input.supervisorIds !== undefined) {
      if (!input.supervisorIds.length)
        throw new BadRequestException('Select at least one supervisor.');
      const rows = await this.repository.supervisorsByIds(input.supervisorIds, session, research);
      if (
        rows.length !== input.supervisorIds.length ||
        rows.some((row) => row.archivedAt && !previous?.supervisorIds.includes(row._id.toString()))
      )
        throw new BadRequestException(
          'Select existing active supervisors. Historical archived supervisors may be retained.',
        );
    }
    if (input.goalIds !== undefined) {
      const rows = await this.repository.goals(input.goalIds, session, research);
      if (
        input.goalIds.some(
          (id) => !rows.some((row) => row._id.toString() === id) && !previous?.goalIds.includes(id),
        )
      )
        throw new BadRequestException('New goal links must reference existing goals.');
    }
    if (input.checkpointRefs === undefined) return undefined;
    const refs: CheckpointReference[] = input.checkpointRefs.map((ref) => ({ ...ref }));
    for (const ref of refs) {
      const prior = previous?.checkpointRefs.find(
        (old) => old.levelNumber === ref.levelNumber && old.checkpointId === ref.checkpointId,
      );
      const levelId = await captureLevelId(
        this.connection,
        ref.levelNumber,
        ref.levelId,
        session,
        research,
        prior?.levelId,
      );
      if (ref.checkpointIdentity || !prior) ref.levelId = levelId;
      else if (prior.levelId) ref.levelId = prior.levelId;
      if (!ref.checkpointIdentity && prior) {
        if (prior.checkpointIdentity) ref.checkpointIdentity = prior.checkpointIdentity;
        continue;
      }
      if (ref.checkpointIdentity && ref.checkpointIdentity === prior?.checkpointIdentity) continue;
      const identity = await this.repository.checkpointIdentity(
        ref.levelNumber,
        ref.checkpointId,
        session,
        research,
      );
      if (ref.checkpointIdentity && ref.checkpointIdentity !== identity)
        throw new BadRequestException('The checkpoint was replaced. Reload before linking.');
      ref.checkpointIdentity = identity;
    }
    return refs;
  }

  private actionDetails(
    row: MeetingActionsRecord,
    byTask: Map<string, LinkedTaskState>,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return row.actions.map((action) => {
      const valid = action.linkedTaskIds.flatMap((source) =>
        byTask.has(source) ? [byTask.get(source)!] : [],
      );
      return {
        ...action,
        meetingVersion: editVersion(row),
        meetingId: row._id.toString(),
        linkedTasks: action.linkedTaskIds.map(
          (source) =>
            byTask.get(source) ?? {
              sourceId: source,
              weekId: source.split(':')[0],
              taskId: source.split(':')[1],
              title: 'Unavailable task',
              status: null,
              date: '',
              missing: true as const,
            },
        ),
        progress: linkedProgress(valid, action.linkedTaskIds.length),
      };
    });
  }
  private async details(
    rows: MeetingRecord[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<MeetingResponse[]> {
    requireResearchScope(research);

    const supervisorIds = [...new Set(rows.flatMap((r) => r.supervisorIds))],
      goalIds = [...new Set(rows.flatMap((r) => r.goalIds))],
      sources = [...new Set(rows.flatMap((r) => r.actions.flatMap((a) => a.linkedTaskIds)))];
    // Sequential reads share one snapshot session; no N+1 requests or concurrent session operations.
    const supervisors = await this.repository.supervisorsByIds(supervisorIds, session, research);
    const goals = await this.repository.goals(goalIds, session, research),
      levels = await this.repository.levels(
        [...new Set(rows.flatMap((r) => r.checkpointRefs.map((c) => c.levelNumber)))],
        session,
        research,
      ),
      tasks = await this.repository.taskStates(sources, session, research);
    const byTask = new Map(tasks.map((t) => [t.sourceId, t])),
      byGoal = new Map(goals.map((g) => [g._id.toString(), g])),
      bySupervisor = new Map(supervisors.map((s) => [s._id.toString(), s]));
    return rows.map((row) => ({
      ...response(row),
      scheduledLocal: meetingLocalTime(row.scheduledAt, this.clock.timezone),
      scheduledLabel: meetingTimeLabel(row.scheduledAt, this.clock.timezone),
      supervisors: row.supervisorIds.map((id) => {
        const s = bySupervisor.get(id);
        return s
          ? response(s)
          : { id, name: 'Unavailable supervisor', missing: true as const, archivedAt: null };
      }),
      linkedGoals: row.goalIds.map((id) => {
        const g = byGoal.get(id);
        return g
          ? { id, title: g.title, status: g.status, missing: false }
          : { id, title: 'Unavailable goal', status: null, missing: true };
      }),
      linkedCheckpoints: row.checkpointRefs.map((ref) => {
        const { checkpoint, resolution } = resolveCheckpoint(ref, levels);
        return {
          ...ref,
          displayNumber:
            resolution === 'resolved'
              ? levels.find((level) => level.levelNumber === ref.levelNumber)?.displayNumber
              : null,
          resolution,
          title:
            checkpoint?.title ??
            (resolution === 'unverified'
              ? 'Unverified historical checkpoint'
              : 'Unavailable checkpoint'),
          completed: checkpoint?.completed ?? null,
          missing: !checkpoint,
        };
      }),
      actions: this.actionDetails(row, byTask, research),
    }));
  }
  list(
    filter: MeetingFilterDto = {},
    research: ResearchContext = missingResearchScope(),
  ): Promise<MeetingListResponse> {
    requireResearchScope(research);

    return this.read(
      async (session) => ({
        timezone: this.clock.timezone,
        items: await this.details(
          await this.repository.selectMeetings(filter, session, research),
          session,
          research,
        ),
      }),
      research,
    );
  }
  detail(id: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.read(
      async (session) => ({
        timezone: this.clock.timezone,
        ...(await this.details([await this.meeting(id, session, research)], session, research))[0],
      }),
      research,
    );
  }
  create(input: CreateMeetingDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    required(input, ['title', 'supervisorIds']);
    if (!input.scheduledAt && !input.scheduledLocal)
      throw new BadRequestException('A scheduled date and time is required.');
    const fields = this.fields(input);
    return this.writes.run(research, [WorkspacePermission.MEETING_MANAGE], async (session) => {
      const checkpointRefs = await this.references(input, session, undefined, research);
      const record = await this.repository.createMeeting(
        {
          ...fields,
          ...(checkpointRefs ? { checkpointRefs } : {}),
          type: input.type ?? MeetingType.Online,
        },
        session,
        research,
      );
      return (await this.details([record], session, research))[0];
    });
  }
  edit(
    id: string,
    input: MeetingFieldsDto,
    version?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.MEETING_MANAGE], async (session) => {
      const old = await this.meeting(id, session, research);
      assertEditVersion(old, version);
      this.editable(old);
      const checkpointRefs = await this.references(input, session, old, research);
      const fields = { ...this.fields(input, old), ...(checkpointRefs ? { checkpointRefs } : {}) };
      const record = await this.repository.updateMeeting(old, fields, session, research);
      return (await this.details([record], session, research))[0];
    });
  }
  status(
    id: string,
    status: MeetingRecord['status'],
    version?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.MEETING_MANAGE], async (session) => {
      const old = await this.meeting(id, session, research);
      assertEditVersion(old, version);
      this.editable(old);
      const row = await this.repository.updateMeeting(old, { status }, session, research);
      return (await this.details([row], session, research))[0];
    });
  }
  archive(id: string, version?: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.MEETING_MANAGE], async (session) => {
      const old = await this.meeting(id, session, research);
      assertEditVersion(old, version);
      if (old.archivedAt) return response(old);
      const row = await this.repository.updateMeeting(
        old,
        { archivedAt: this.clock.now() },
        session,
        research,
      );
      return response(row);
    });
  }
  action(
    id: string,
    actionId: string | null,
    input: ActionFieldsDto,
    remove = false,
    version?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (!actionId) required(input, ['title', 'phase']);
    else this.id(actionId);
    return this.writes.run(research, [WorkspacePermission.MEETING_MANAGE], async (session) => {
      const meeting = await this.meeting(id, session, research);
      assertEditVersion(meeting, version);
      this.editable(meeting);
      const old = actionId ? meeting.actions.find((a) => a.id === actionId) : undefined;
      if (actionId && !old) throw new NotFoundException('Meeting action not found.');
      if (input.dueDate != null && calendarOrdinal(input.dueDate) === null)
        throw new BadRequestException('Due date must be a real calendar date.');
      if (input.linkedTaskIds !== undefined) {
        validTaskReferences(input.linkedTaskIds);
        const available = await this.repository.taskStates(input.linkedTaskIds, session, research);
        if (
          input.linkedTaskIds.some(
            (source) =>
              !available.some((t) => t.sourceId === source) && !old?.linkedTaskIds.includes(source),
          )
        )
          throw new BadRequestException('New task links must reference existing weekly tasks.');
      }
      const now = this.clock.now(),
        newAction = {
          ...(old ?? {
            id: new Types.ObjectId().toString(),
            description: '',
            dueDate: null,
            status: MeetingActionStatus.Pending,
            linkedTaskIds: [],
            createdAt: now,
          }),
          ...defined(input),
          updatedAt: now,
        } as MeetingAction;
      if (!old && meeting.actions.length >= 200)
        throw new BadRequestException('A meeting supports at most 200 actions.');
      const actions = remove
        ? meeting.actions.filter((a) => a.id !== actionId)
        : old
          ? meeting.actions.map((a) => (a.id === actionId ? newAction : a))
          : [...meeting.actions, newAction];
      const row = await this.repository.updateMeeting(meeting, { actions }, session, research);
      return (await this.details([row], session, research))[0];
    });
  }
  actions(filter: ActionFilterDto = {}, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    if (filter.dueDate && calendarOrdinal(filter.dueDate) === null)
      throw new BadRequestException('Invalid action due date.');
    return this.read(async (session) => {
      const today = this.clock.dateAt(this.clock.now()),
        rows = await this.repository.selectActionMeetings(filter, today, session, research),
        tasks = await this.repository.taskStates(
          [
            ...new Set(
              rows.flatMap((row) => row.actions.flatMap((action) => action.linkedTaskIds)),
            ),
          ],
          session,
          research,
        );
      const byTask = new Map(tasks.map((task) => [task.sourceId, task]));
      const items = rows
        .flatMap((row) =>
          this.actionDetails(row, byTask, research).map((action) => ({
            ...action,
            meetingTitle: row.title,
            meetingArchived: !!row.archivedAt,
            overdue:
              !!action.dueDate &&
              action.dueDate < today &&
              action.status !== MeetingActionStatus.Completed,
          })),
        )
        .sort(
          (a, b) =>
            (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.id.localeCompare(b.id),
        );
      return { timezone: this.clock.timezone, today, items };
    }, research);
  }
  summary(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.read(async (session) => {
      const now = this.clock.now(),
        today = this.clock.dateAt(now),
        summary = await this.repository.summary(now, today, session, research),
        next = summary.next;
      return {
        timezone: this.clock.timezone,
        today,
        ...summary.counts,
        nextMeeting: next
          ? {
              id: next._id.toString(),
              title: next.title,
              scheduledAt: next.scheduledAt,
              scheduledLabel: meetingTimeLabel(next.scheduledAt, this.clock.timezone),
            }
          : null,
      };
    }, research);
  }
}

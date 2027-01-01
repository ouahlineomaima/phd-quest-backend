import { ACTIVITY_COLLECTIONS } from '../../../../database/research-scope';
import { defaultIslandStyle } from '../../../roadmap/business/services/island-style';
import { CHALLENGE_MODEL } from '../../../challenges/persistence/models/challenge.model';
import { challengeOwner } from '../../../challenges/business/services/challenge-tracking';
import type { RoadmapYear } from '../../../roadmap/persistence/interfaces/roadmap-state.interface';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchActivityFilter,
  researchFields,
  researchActivityFields,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { FOCUS_MODEL } from '../../../focus-sessions/persistence/models/focus-session.model';
import {
  RESOURCE_CATEGORY_MODEL,
  RESOURCE_MODEL,
  RESOURCE_LINK_MODEL,
} from '../../../resources/persistence/models/resource.model';
import { FocusState } from '../../../focus-sessions/persistence/enums/focus.enums';
import {
  freezeBreak,
  standaloneBreak,
} from '../../../focus-sessions/business/services/focus-break';
import type {
  FocusBreak,
  FocusSession,
} from '../../../focus-sessions/persistence/interfaces/focus-session.interface';
import { randomUUID } from 'node:crypto';
import {
  SKILL_CATEGORY_MODEL,
  RESEARCH_SKILL_MODEL,
  SKILL_TREE_STATE_MODEL,
} from '../../../research-skills/persistence/models/research-skill.model';
import {
  MEETING_MODEL,
  SUPERVISOR_MODEL,
} from '../../../supervisor-meetings/persistence/models/meeting.model';
import { preparationCamp } from '../../../roadmap/business/services/preparation-camp';
import { applicationRevision } from '../../../../database/application-write';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types, HydratedDocument } from 'mongoose';
import {
  BACKUP_SECTIONS,
  BackupFile,
  LegacyBackupFile,
  BackupSection,
} from '../interfaces/backup.interface';
import { WEEKLY_PLAN_MODEL } from '../../../weekly-plans/persistence/models/weekly-plan.model';
import { XP_TRANSACTION_MODEL } from '../../../gamification/persistence/models/xp-transaction.model';
import { DAILY_ACTIVITY_MODEL } from '../../../daily-activity/persistence/models/daily-activity.model';
import { ROADMAP_MODEL } from '../../../roadmap/persistence/models/roadmap.model';
import { ROADMAP_STATE_MODEL } from '../../../roadmap/persistence/models/roadmap-state.model';
import { GOAL_MODEL } from '../../../goals/persistence/models/goal.model';
import { ACHIEVEMENT_MODEL } from '../../../achievements/persistence/models/achievement.model';
const MODELS: Record<BackupSection, string> = {
  challenges: CHALLENGE_MODEL,
  resourceCategories: RESOURCE_CATEGORY_MODEL,
  resources: RESOURCE_MODEL,
  resourceLinks: RESOURCE_LINK_MODEL,
  weeklyPlans: WEEKLY_PLAN_MODEL,
  xpTransactions: XP_TRANSACTION_MODEL,
  dailyActivity: DAILY_ACTIVITY_MODEL,
  roadmapLevels: ROADMAP_MODEL,
  roadmapState: ROADMAP_STATE_MODEL,
  goals: GOAL_MODEL,
  achievements: ACHIEVEMENT_MODEL,
  focusSessions: FOCUS_MODEL,
  supervisors: SUPERVISOR_MODEL,
  supervisorMeetings: MEETING_MODEL,
  skillCategories: SKILL_CATEGORY_MODEL,
  researchSkills: RESEARCH_SKILL_MODEL,
  skillTreeState: SKILL_TREE_STATE_MODEL,
};
const dateFields = new Set([
  'createdAt',
  'updatedAt',
  'completedAt',
  'validationUpdatedAt',
  'firstCheckpointValidatedAt',
  'firstCompletedAt',
  'firstNativeCompletedAt',
  'validatedAt',
  'firstValidatedAt',
  'awardedAt',
  'occurredAt',
  'firstActivityAt',
  'lastActivityAt',
  'unlockedAt',
  'scheduledAt',
  'archivedAt',
  'changedAt',
  'initializedAt',
  'startedAt',
  'endedAt',
  'intervalStartedAt',
  'lastHeartbeatAt',
  'leaseUntil',
  'activityUntil',
  'discardedAt',
  'lastChangedAt',
  'notifiedAt',
  'breakNotifiedAt',
]);
function dates(value: unknown): unknown {
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(dates);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        key === 'migrationSources'
          ? item
          : dateFields.has(key) && typeof item === 'string'
            ? new Date(item)
            : dates(item),
      ]),
    );
  return value;
}
@Injectable()
export class BackupRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  private model(section: BackupSection): Model<Record<string, unknown>> {
    return this.connection.model<Record<string, unknown>>(MODELS[section]);
  }
  revision(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return applicationRevision(this.connection, session, research);
  }
  async data(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<BackupFile['data']> {
    requireResearchScope(research);

    const data = {} as Record<BackupSection, unknown[]>;
    for (const section of BACKUP_SECTIONS) {
      const rows = await this.model(section)
        .collection.find(
          section === 'challenges'
            ? challengeOwner(research)
            : ACTIVITY_COLLECTIONS.includes(
                  this.model(section).collection.name as (typeof ACTIVITY_COLLECTIONS)[number],
                )
              ? researchActivityFilter(research)
              : researchFilter(research),
          { session },
        )
        .sort({ _id: 1 })
        .toArray();
      data[section] = rows.map((row) => {
        const {
          _id,
          __v,
          editVersion,
          workspaceId: _workspaceId,
          userId: _userId,
          ...fields
        } = row;
        if (section === 'roadmapState')
          fields.years = (fields.years as RoadmapYear[]).map((year) => ({
            ...year,
            islandStyle: year.islandStyle ?? defaultIslandStyle(year.id),
          }));
        if (section === 'focusSessions' && fields.state) {
          fields.ownerId = null;
          fields.ownerToken = null;
          fields.heartbeatSequence = 0;
          fields.leaseUntil = null;
          fields.activityUntil = null;
          if (fields.state === 'running' || fields.state === 'paused')
            fields.timerPolicy = 'manual';
        }
        return JSON.parse(JSON.stringify({ id: _id.toString(), ...fields })) as Record<
          string,
          unknown
        >;
      });
    }
    // Each section comes from its registered domain model; JSON serialization normalizes dates.
    return data as BackupFile['data'];
  }
  prepare(backup: LegacyBackupFile, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const prepared = {} as Record<BackupSection, HydratedDocument<Record<string, unknown>>[]>;
    for (const section of BACKUP_SECTIONS) {
      prepared[section] = (backup.data[section] ?? []).map((row) => {
        const { id, ...originalFields } = row;
        const fields: Record<string, unknown> = { ...originalFields };
        if (section === 'challenges') {
          fields.restored = true;
          fields.prospectiveFreezes = 0;
          fields.tier = 'personal';
          fields.editVersion = randomUUID();
          fields.requestId = randomUUID();
          if (!['completed', 'cancelled', 'expired'].includes(String(fields.status))) {
            fields.status = 'cancelled';
            fields.cancelledAt = this.connection.base.now();
          }
          if (fields.completionEvidence && typeof fields.completionEvidence === 'object')
            fields.completionEvidence = { ...fields.completionEvidence, prospectiveFreezes: 0 };
        }
        if (section === 'weeklyPlans') fields.editVersion = randomUUID();
        if (section === 'focusSessions') {
          if (fields.break) {
            fields.break = freezeBreak(
              dates(fields.break) as FocusBreak,
              new Date(backup.exportedAt),
            );
            fields.updatedAt = backup.exportedAt;
          }
          const targetBreak = standaloneBreak(dates(fields) as FocusSession);
          const frozen = targetBreak ? freezeBreak(targetBreak, new Date(backup.exportedAt)) : null;
          if (frozen) {
            Object.assign(fields, {
              state: frozen.state,
              confirmedMilliseconds: frozen.confirmedMilliseconds,
              focusedSeconds: Math.floor(frozen.confirmedMilliseconds / 1000),
              intervalStartedAt: null,
              lastHeartbeatAt: frozen.lastChangedAt,
              endedAt: frozen.endedAt,
              ownerId: null,
              ownerToken: null,
              heartbeatSequence: 0,
              leaseUntil: null,
              activityUntil: null,
              recovered: true,
              updatedAt: backup.exportedAt,
            });
            if (frozen.state === FocusState.Stopped) {
              delete fields.activeSlot;
              fields.completionType =
                frozen.confirmedMilliseconds >= frozen.targetSeconds * 1000
                  ? 'target-reached'
                  : 'stopped-early';
            }
          }
          if (fields.state === 'running' || fields.state === 'paused') {
            const extra =
              fields.state === 'running' && typeof fields.intervalStartedAt === 'string'
                ? Math.max(0, Date.parse(backup.exportedAt) - Date.parse(fields.intervalStartedAt))
                : 0;
            const milliseconds =
              Number(fields.confirmedMilliseconds ?? Number(fields.focusedSeconds) * 1000) + extra;
            Object.assign(fields, {
              state: 'paused',
              activeSlot: 'workspace',
              confirmedMilliseconds: milliseconds,
              focusedSeconds: Math.floor(milliseconds / 1000),
              lastHeartbeatAt: backup.exportedAt,
              intervalStartedAt: null,
              leaseUntil: null,
              activityUntil: null,
              ownerId: null,
              ownerToken: null,
              heartbeatSequence: 0,
              recovered: true,
            });
          }
          if (fields.state || fields.effectiveSeconds !== undefined || fields.applicationMode)
            fields.editVersion = randomUUID();
        }
        if (section === 'roadmapLevels' && fields.targetDate)
          fields.targetDateChangedAt = this.connection.base.now();
        if (section === 'roadmapState' && fields.defenseTargetDate)
          fields.defenseTargetChangedAt = this.connection.base.now().toISOString();
        const record = new (this.model(section))({
          ...(section === 'challenges'
            ? { ...(dates(fields) as object), ...challengeOwner(research) }
            : ACTIVITY_COLLECTIONS.includes(
                  this.model(section).collection.name as (typeof ACTIVITY_COLLECTIONS)[number],
                )
              ? researchActivityFields(research, dates(fields) as object)
              : researchFields(research, dates(fields) as object)),
          _id: section === 'challenges' ? id : new Types.ObjectId(id),
        });
        if (record.validateSync())
          throw new BadRequestException({
            code: 'INVALID_BACKUP',
            message: 'Backup violates application record schemas.',
            details: [{ field: section, message: 'Check required fields and field limits.' }],
          });
        return record;
      });
    }
    // Old v1 backups restore every historical record unchanged, then gain the missing camp.
    if (
      backup.data.roadmapLevels.length &&
      !backup.data.roadmapLevels.some((row) => row.levelNumber === 0)
    ) {
      prepared.roadmapLevels.push(
        new (this.model('roadmapLevels'))({
          ...researchFields(research, preparationCamp()),
          createdAt: new Date(backup.exportedAt),
          updatedAt: new Date(backup.exportedAt),
        }),
      );
    }
    if (
      prepared.roadmapLevels.some(
        (record) => record.levelNumber === 0 && record.status === 'current',
      )
    ) {
      for (const record of prepared.roadmapLevels)
        if (
          typeof record.levelNumber === 'number' &&
          record.levelNumber > 0 &&
          record.status === 'current'
        )
          record.status = 'locked';
    }
    return prepared;
  }
  async replace(
    prepared: Record<BackupSection, HydratedDocument<Record<string, unknown>>[]>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    requireResearchTransaction(session);
    const otherActive = await this.connection.collection('focus_sessions').findOne(
      {
        userId: new Types.ObjectId(research.userId),
        workspaceId: { $ne: new Types.ObjectId(research.workspaceId) },
        activeSlot: 'workspace',
      },
      { session, projection: { _id: 1 } },
    );
    if (otherActive && prepared.focusSessions.some((row) => row.activeSlot === 'workspace'))
      throw new ConflictException('An active timer slot is unavailable for this restore.');
    for (const section of BACKUP_SECTIONS) {
      await this.model(section).deleteMany(
        section === 'challenges'
          ? challengeOwner(research)
          : ACTIVITY_COLLECTIONS.includes(
                this.model(section).collection.name as (typeof ACTIVITY_COLLECTIONS)[number],
              )
            ? researchActivityFilter(research)
            : researchFilter(research),
        { session },
      );
      // Canonical documents already passed the trusted Mongoose schemas. Native insertion preserves every historical timestamp.
      if (prepared[section].length)
        await this.model(section).collection.insertMany(
          prepared[section].map((record) =>
            section === 'challenges'
              ? { ...record.toObject({ versionKey: false }), ...challengeOwner(research) }
              : ACTIVITY_COLLECTIONS.includes(
                    this.model(section).collection.name as (typeof ACTIVITY_COLLECTIONS)[number],
                  )
                ? researchActivityFields(research, record.toObject({ versionKey: false }))
                : researchFields(research, record.toObject({ versionKey: false })),
          ),
          { session, ordered: true },
        );
    }
  }
  async transactionReady(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const hello = await this.connection.db!.admin().command({ hello: 1 });
    return (
      !!hello.setName &&
      hello.isWritablePrimary === true &&
      typeof hello.logicalSessionTimeoutMinutes === 'number'
    );
  }
}

import { ResearchWriteService } from '../../../../database/research-write.service';
import { socialEvidence } from '../../../social/business/services/social-evidence';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { GoalStatus, GoalType } from '../../persistence/enums/goal.enums';
import {
  goalContainsDate,
  goalScope,
  validateGoalPeriod,
  eligiblePromotions,
} from './goal-periods';
import { planningDigest } from '../../../weekly-plans/business/services/planning-rules';
import type { GoalRecord } from '../../persistence/interfaces/goal.interface';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import type { GoalResponse } from '../../api/dtos/goal-response.dto';
import { goalProgress } from './goal-progress';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { calendarOrdinal } from '../../../../common/calendar';
import { GoalsRepository } from '../../persistence/repositories/goals.repository';
import { CreateGoalDto, EditGoalDto, GoalFilterDto } from '../../api/dtos/goal.dto';
@Injectable()
export class GoalsService {
  constructor(
    private readonly repository: GoalsRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly achievements: AchievementsService,
    private readonly writes: ResearchWriteService,
  ) {}
  async list(
    filter: GoalFilterDto,
    session?: ClientSession,
    limit?: number,
    research: ResearchContext = missingResearchScope(),
  ): Promise<GoalResponse[]> {
    requireResearchScope(research);

    if (!session)
      return this.connection.transaction((tx) => this.list(filter, tx, limit, research), {
        readConcern: { level: 'snapshot' },
      });
    return this.withProgress(
      await this.repository.list(filter, session, limit, research),
      session,
      research,
    );
  }
  async byIds(
    ids: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<GoalResponse[]> {
    requireResearchScope(research);

    return ids.length
      ? this.withProgress(await this.repository.byIds(ids, session, research), session, research)
      : [];
  }
  private async withProgress(
    records: Awaited<ReturnType<GoalsRepository['list']>>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<GoalResponse[]> {
    requireResearchScope(research);

    const sources = [...new Set(records.flatMap((record) => record.linkedTaskIds ?? []))];
    const tasks = await this.repository.taskStates(sources, session, research),
      bySource = new Map(tasks.map((task) => [task.sourceId, task]));
    return records.map((record) => {
      const linkedTaskIds = record.linkedTaskIds ?? [];
      const linkedTasks = linkedTaskIds.map((source) => {
        const task = bySource.get(source);
        if (!task)
          throw new ConflictException(
            'A linked task no longer exists. Correct the goal links before continuing.',
          );
        return task;
      });
      return {
        ...record,
        scope: goalScope(record),
        editVersion: planningDigest(record),
        linkedTaskIds,
        linkedTasks,
        progress: goalProgress(linkedTasks),
      };
    });
  }
  private async response(
    record: Awaited<ReturnType<GoalsRepository['insert']>>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return (await this.withProgress([record], session, research))[0];
  }
  activeCount(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.repository.activeCount(session, research);
  }
  records(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.repository.list({}, session, undefined, research);
  }
  taskStates(
    sources: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.repository.taskStates(sources, session, research);
  }
  async validateMetadata(
    input: EditGoalDto,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const { linkedTaskIds: _links, ...metadata } = input;
    await this.references(metadata, session, research);
    // Planning validates all goals; leave unrelated legacy records unchanged.
    // Explicit stable-ID inputs still resolve their immutable alias before saving.
    if (input.relatedRoadmapLevelId !== undefined)
      input.relatedRoadmapLevel = metadata.relatedRoadmapLevel;
  }
  persist(
    record: GoalRecord,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.repository.saveProjection(record, session, research);
  }
  async assertPeriod(
    record: Partial<GoalRecord>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    validateGoalPeriod(record);
    const tasks = await this.repository.taskStates(record.linkedTaskIds ?? [], session, research);
    if (tasks.some((task) => !goalContainsDate(record, task.date)))
      throw new ConflictException({
        code: 'GOAL_PERIOD_CONFLICT',
        message:
          'A selected task is outside this goal period. Explicitly promote the goal or remove that association.',
        details: {
          promotions: eligiblePromotions(
            record,
            tasks.map((task) => task.date),
          ),
        },
      });
  }
  private async references(
    input: EditGoalDto,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (input.linkedTaskIds !== undefined) {
      const ids = input.linkedTaskIds;
      if (
        !Array.isArray(ids) ||
        ids.length > 200 ||
        new Set(ids).size !== ids.length ||
        ids.some(
          (id) =>
            typeof id !== 'string' || !/^\d{4}-\d{2}-\d{2}:[a-z0-9][a-z0-9_-]{0,63}$/.test(id),
        )
      )
        throw new BadRequestException('Use up to 200 unique weekId:taskId links.');
      if ((await this.repository.taskStates(ids, session, research)).length !== ids.length)
        throw new BadRequestException(
          'Every linked task must exist in its referenced weekly plan.',
        );
    }
    if (input.targetDate != null && calendarOrdinal(input.targetDate) === null)
      throw new BadRequestException('Target date must be a real YYYY-MM-DD calendar date.');
    if (input.relatedWeekId != null) {
      const ordinal = calendarOrdinal(input.relatedWeekId);
      if (
        ordinal === null ||
        ordinal % 7 !== 0 ||
        !(await this.repository.weekExists(input.relatedWeekId, session, research))
      )
        throw new BadRequestException('Related week must be an existing Sunday-start weekly plan.');
    }
    if (
      input.relatedRoadmapLevelId === null ||
      (input.relatedRoadmapLevel === null && input.relatedRoadmapLevelId === undefined)
    ) {
      input.relatedRoadmapLevel = null;
      input.relatedRoadmapLevelId = null;
    } else if (input.relatedRoadmapLevelId) {
      const level = await this.repository.levelById(input.relatedRoadmapLevelId, session, research);
      if (!level)
        throw new BadRequestException('Related research level does not exist in this workspace.');
      if (input.relatedRoadmapLevel != null && input.relatedRoadmapLevel !== level.levelNumber)
        throw new BadRequestException('Level identity does not match its immutable legacy alias.');
      input.relatedRoadmapLevel = level.levelNumber as number;
    }
    if (input.relatedRoadmapLevel != null) {
      const level = await this.repository.levelExists(input.relatedRoadmapLevel, session, research);
      if (!level) throw new BadRequestException('Related research level does not exist.');
      input.relatedRoadmapLevelId = level._id.toString();
    }
  }
  private async detail(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (!/^[a-f0-9]{24}$/i.test(id)) throw new BadRequestException('Invalid goal ID.');
    const record = await this.repository.find(id, session, research);
    if (!record) throw new NotFoundException('Goal not found.');
    return record;
  }
  create(
    input: CreateGoalDto,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const work = async (session: ClientSession) => {
      await this.references(input, session, research);
      await this.assertPeriod(input, session, research);
      const { promotionConfirmed: _promotion, ...fields } = input;
      return this.response(
        await this.repository.insert(
          {
            ...fields,
            type: input.scope ?? input.type ?? GoalType.Research,
            description: input.description ?? '',
          },
          session,
          research,
        ),
        session,
        research,
      );
    };
    return session
      ? work(session)
      : this.writes.run(research, [WorkspacePermission.GOAL_CREATE], work);
  }
  edit(
    id: string,
    input: EditGoalDto,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    // Transformed DTO instances can carry declared-but-undefined properties. They
    // must not erase the saved scope when validating a partial update's final state.
    input = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
    const work = async (session: ClientSession) => {
      const record = await this.detail(id, session, research);
      if (record.status === GoalStatus.Archived)
        throw new ConflictException('Archived goals are preserved and cannot be edited.');
      await this.references(input, session, research);
      const final = { ...record, ...input };
      if (input.scope && record.scope && input.scope !== record.scope && !input.promotionConfirmed)
        throw new ConflictException(
          'Confirm this goal scope change explicitly; all current contributions will be checked.',
        );
      await this.assertPeriod(final, session, research);
      const { promotionConfirmed: _promotion, ...fields } = input;
      return this.response(
        await this.repository.update(
          id,
          {
            ...fields,
            description:
              input.description === null ? '' : (input.description ?? record.description),
          },
          session,
          research,
        ),
        session,
        research,
      );
    };
    return session
      ? work(session)
      : this.writes.run(
          research,
          [WorkspacePermission.GOAL_UPDATE, WorkspacePermission.GOAL_PROMOTE],
          work,
        );
  }
  transition(
    id: string,
    action: 'complete' | 'reopen' | 'archive',
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const work = async (session: ClientSession) => {
      const record = await this.detail(id, session, research);
      const status =
        action === 'complete'
          ? GoalStatus.Completed
          : action === 'reopen'
            ? GoalStatus.Active
            : GoalStatus.Archived;
      if (record.status === status)
        return this.response(this.repository.response(record), session, research);
      if (record.status === GoalStatus.Archived)
        throw new ConflictException(
          'Archived goals cannot be reopened or completed. Create a new goal to resume this work.',
        );
      const now = this.clock.now();
      const updated = await this.repository.update(
        id,
        {
          status,
          completedAt:
            action === 'complete' ? now : action === 'reopen' ? null : record.completedAt,
          firstCompletedAt:
            action === 'complete' ? (record.firstCompletedAt ?? now) : record.firstCompletedAt,
          ...(action === 'complete' && record.legacyValidationOnly
            ? {
                legacyValidationOnly: false,
                firstNativeCompletedAt: record.firstNativeCompletedAt ?? now,
              }
            : {}),
        },
        session,
        research,
      );
      if (action === 'complete' && !record.firstCompletedAt)
        await socialEvidence(this.connection, session, research, 'goals', id, now, 1);
      await this.achievements.evaluateCurrent(session, research);
      return this.response(updated, session, research);
    };
    return session
      ? work(session)
      : this.writes.run(
          research,
          [
            action === 'archive'
              ? WorkspacePermission.GOAL_ARCHIVE
              : action === 'reopen'
                ? WorkspacePermission.GOAL_REOPEN
                : WorkspacePermission.GOAL_VALIDATE,
          ],
          work,
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
          },
        );
  }
}

import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, isObjectIdOrHexString, mongo } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { ApplicationClock } from '../../../../common/application-clock';
import { GamificationService } from '../../../gamification/business/services/gamification.service';
import { DailyActivityService } from '../../../daily-activity/business/services/daily-activity.service';
import { WeeklyPlansRepository } from '../../persistence/repositories/weekly-plans.repository';
import { TaskStatus } from '../../persistence/enums/task.enums';
import { WeeklyPlanRecord } from '../../persistence/interfaces/weekly-plan.interface';
import { ProgressSnapshotDto, TaskMutationDto } from '../../api/dtos/task-progress.dto';
import { weeklyProgress } from './weekly-progress';
import { weeklyPeriod } from './planning-rules';
import { socialEvidence } from '../../../social/business/services/social-evidence';

@Injectable()
export class TaskProgressService {
  constructor(
    private readonly plans: WeeklyPlansRepository,
    private readonly gamification: GamificationService,
    private readonly activity: DailyActivityService,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly achievements: AchievementsService,
    private readonly writes: ResearchWriteService,
  ) {}
  private validateIds(planId: string, taskId?: string) {
    if (
      !isObjectIdOrHexString(planId) ||
      (taskId !== undefined && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(taskId))
    )
      throw new BadRequestException('Invalid plan or task identifier');
  }
  private async snapshot(
    plan: WeeklyPlanRecord,
    session: ClientSession,
    at: Date,
    research: ResearchContext = missingResearchScope(),
  ): Promise<ProgressSnapshotDto> {
    requireResearchScope(research);

    const earned = await this.gamification.earnedForWeek(plan.weekId, session, research);
    const gamification = await this.gamification.summary(session, at, research);
    const history = await this.plans.focusTaskIds(plan, session, research);
    const response = this.plans.toResponse(plan);
    response.reviewEligible = plan.weekId <= weeklyPeriod(this.clock.dateAt(at)).weekId;
    response.tasks = response.tasks.map((task) => ({
      ...task,
      hasFocusHistory: history.has(task.id),
    }));
    return {
      plan: response,
      weeklyProgress: weeklyProgress(plan, earned),
      gamification,
    };
  }
  async read(
    planId: string,
    research: ResearchContext = missingResearchScope(),
  ): Promise<ProgressSnapshotDto> {
    requireResearchScope(research);

    this.validateIds(planId);
    return this.connection.transaction(
      async (session) => {
        const plan = await this.plans.recordById(planId, session, research);
        if (!plan) throw new NotFoundException();
        return this.snapshot(plan, session, this.clock.now(), research);
      },
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
  }
  async change(
    planId: string,
    taskId: string,
    action: 'complete' | 'reopen',
    actualMinutes?: number,
    research: ResearchContext = missingResearchScope(),
  ): Promise<TaskMutationDto> {
    requireResearchScope(research);

    this.validateIds(planId, taskId);
    // Validate here too: orchestration may be called outside an HTTP controller.
    if (
      actualMinutes !== undefined &&
      (!Number.isInteger(actualMinutes) || actualMinutes < 0 || actualMinutes > 1440)
    )
      throw new BadRequestException('Actual minutes must be an integer from 0 to 1440');
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.writes.run(
          research,
          [
            action === 'reopen'
              ? WorkspacePermission.TASK_REOPEN
              : WorkspacePermission.TASK_COMPLETE,
          ],
          async (session) => {
            let plan = await this.plans.recordById(planId, session, research);
            if (!plan) throw new NotFoundException();
            const task = plan.tasks.find((item) => item.id === taskId);
            if (!task) throw new NotFoundException();
            const at = this.clock.now(),
              next = action === 'complete' ? TaskStatus.Completed : TaskStatus.Pending;
            if (task.status === next)
              return {
                changed: false,
                xpAwarded: 0,
                ...(await this.snapshot(plan, session, at, research)),
              };
            if (![TaskStatus.Pending, TaskStatus.Completed].includes(task.status))
              throw new ConflictException('Task state does not allow this transition');
            let xpAwarded = 0;
            const first =
              task.firstCompletedAt ??
              (task.status === TaskStatus.Completed ? (task.completedAt ?? at) : null);
            plan = await this.plans.transition(
              planId,
              taskId,
              task.status,
              {
                status: next,
                completedAt: action === 'complete' ? at : null,
                firstCompletedAt: first ?? (action === 'complete' ? at : null),
                actualMinutes:
                  action === 'complete'
                    ? (actualMinutes ?? task.actualMinutes)
                    : task.actualMinutes,
              },
              session,
              research,
            );
            if (!plan) throw new ConflictException('Task changed. Refresh and retry.');
            if (action === 'complete') {
              // The first marker covers zero-XP tasks and grandfathered completions. The ledger's unique key is the final reward guard.
              if (!first)
                xpAwarded = await this.gamification.awardTask(
                  {
                    planId,
                    weekId: plan.weekId,
                    taskId,
                    title: task.title,
                    amount: task.xpReward,
                    at,
                  },
                  session,
                  research,
                );
              if (!first) {
                await socialEvidence(
                  this.connection,
                  session,
                  research,
                  'tasks',
                  plan.weekId + ':' + taskId,
                  at,
                  1,
                );
                if (xpAwarded > 0)
                  await socialEvidence(
                    this.connection,
                    session,
                    research,
                    'xp',
                    plan.weekId + ':' + taskId,
                    at,
                    xpAwarded,
                  );
              }
              await this.activity.record(
                {
                  eventId: randomUUID(),
                  sourceId: `${plan.weekId}:${taskId}`,
                  planId,
                  taskId,
                  occurredAt: at,
                },
                session,
                research,
              );
            }
            await this.achievements.evaluateCurrent(session, research);
            return {
              changed: true,
              xpAwarded,
              ...(await this.snapshot(plan, session, at, research)),
            };
          },
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary',
            maxCommitTimeMS: 10000,
          },
        );
      } catch (error) {
        // Driver retries transient transactions/uncertain commits. An upsert can instead fail on a shared date/source unique key: abort, then retry from a fresh snapshot.
        const key: unknown = error instanceof mongo.MongoServerError ? error.keyPattern : undefined;
        if (
          attempt < 2 &&
          error instanceof mongo.MongoServerError &&
          error.code === 11000 &&
          key &&
          typeof key === 'object' &&
          ('date' in key || ('sourceType' in key && 'sourceId' in key))
        )
          continue;
        throw error;
      }
    }
  }
}

import { weeklyCapacity } from '../../../daily-activity/business/services/personal-streak';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { randomUUID } from 'node:crypto';
import { WeeklyPlanningService } from './weekly-planning.service';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { WeeklyPlansRepository } from '../../persistence/repositories/weekly-plans.repository';
import { WeeklyImportInput } from '../../persistence/interfaces/weekly-plan.interface';
import { ImportPreviewDto } from '../../api/dtos/weekly-plan-response.dto';
import { calendarDates, validatePlan } from './plan-validation';

@Injectable()
export class WeeklyPlansService {
  constructor(
    private readonly repository: WeeklyPlansRepository,
    @InjectConnection() private readonly connection: Connection,
    private readonly planner: WeeklyPlanningService,
    private readonly writes: ResearchWriteService,
  ) {}

  list(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.repository.list(research);
  }
  async detail(id: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    if (!isObjectIdOrHexString(id))
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid weekly plan ID',
        details: [{ field: 'id', message: 'Use a valid saved plan ID.' }],
      });
    const plan = await this.repository.findById(id, research);
    if (!plan) throw new NotFoundException();
    return plan;
  }
  async confirm(input: WeeklyImportInput, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const plan = validatePlan(input);
    if (
      plan.tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0) >
      (await weeklyCapacity(this.connection, research))
    )
      throw new ConflictException({
        code: 'WORKLOAD_EXCEEDED',
        message:
          'This import exceeds your weekly research capacity. Use the import merge preview to explicitly adjust capacity or pending estimates.',
      });
    const preview = await this.planner.preview(
      {
        requestId: randomUUID(),
        kind: 'import',
        importedPlan: plan,
        requireNewWeek: true,
      },
      research,
    );
    const result = await this.planner.confirm(
      {
        command: preview.command,
        revision: preview.revision,
        digest: preview.digest,
      },
      research,
    );
    return result.plans.find((record) => record.weekId === plan.weekId)!;
  }

  async updateDescription(
    id: string,
    taskId: string,
    description: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (
      !isObjectIdOrHexString(id) ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(taskId) ||
      typeof description !== 'string' ||
      description.trim().length > 2000
    )
      throw new BadRequestException(
        'Use valid plan/task identifiers and up to 2,000 description characters.',
      );
    return this.writes.run(research, [WorkspacePermission.TASK_UPDATE], async (session) => {
      const plan = await this.repository.updateDescription(
        id,
        taskId,
        description.trim(),
        session,
        research,
      );
      if (!plan) throw new NotFoundException('Weekly plan or task not found.');
      return this.repository.toResponse(plan);
    });
  }

  async preview(
    input: WeeklyImportInput,
    research: ResearchContext = missingResearchScope(),
  ): Promise<ImportPreviewDto> {
    requireResearchScope(research);

    const plan = validatePlan(input);
    const exists = await this.repository.exists(plan.weekId, research);
    const connected = plan.resourceImport
      ? await this.planner.preview(
          { requestId: randomUUID(), kind: 'import', importedPlan: plan },
          research,
        )
      : undefined;
    const total = (tasks: WeeklyImportInput['tasks']) => ({
      taskCount: tasks.length,
      estimatedMinutes: tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0),
      potentialXp: tasks.reduce((sum, task) => sum + task.xpReward, 0),
    });
    return {
      plan,
      resourceImport: connected?.resourceImport ?? null,
      totals: total(plan.tasks),
      days: calendarDates(plan.startDate).map((date) => ({
        date,
        ...total(plan.tasks.filter((task) => task.date === date)),
      })),
      canImport:
        !exists &&
        total(plan.tasks).estimatedMinutes <= (await weeklyCapacity(this.connection, research)) &&
        (!connected || connected.canConfirm),
      conflicts: exists
        ? [
            {
              code: 'WEEK_EXISTS',
              field: 'weekId',
              message:
                'This week is already saved. Importing it again cannot replace or reset its progress.',
            },
          ]
        : total(plan.tasks).estimatedMinutes > (await weeklyCapacity(this.connection, research))
          ? [
              {
                code: 'WORKLOAD_EXCEEDED',
                field: 'tasks',
                message:
                  'Review this import with the planning merge editor and explicitly increase capacity or adjust pending estimates.',
              },
            ]
          : (connected?.issues.map((issue) => ({
              code: issue.code,
              field: issue.id,
              message: issue.message,
            })) ?? []),
    };
  }
}

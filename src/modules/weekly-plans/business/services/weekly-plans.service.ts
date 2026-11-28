import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { applicationWrite } from '../../../../database/application-write';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString, mongo } from 'mongoose';
import { WeeklyPlansRepository } from '../../persistence/repositories/weekly-plans.repository';
import { WeeklyPlanInput } from '../../persistence/interfaces/weekly-plan.interface';
import { ImportPreviewDto } from '../../api/dtos/weekly-plan-response.dto';
import { calendarDates, validatePlan } from './plan-validation';
import { DEFAULT_WEEKLY_CAPACITY } from './planning-rules';

@Injectable()
export class WeeklyPlansService {
  constructor(
    private readonly repository: WeeklyPlansRepository,
    @InjectConnection() private readonly connection: Connection,
    private readonly achievements: AchievementsService,
  ) {}

  list() {
    return this.repository.list();
  }
  async detail(id: string) {
    if (!isObjectIdOrHexString(id))
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid weekly plan ID',
        details: [{ field: 'id', message: 'Use a valid saved plan ID.' }],
      });
    const plan = await this.repository.findById(id);
    if (!plan) throw new NotFoundException();
    return plan;
  }
  async confirm(input: WeeklyPlanInput) {
    const plan = validatePlan(input);
    if (plan.tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0) > DEFAULT_WEEKLY_CAPACITY)
      throw new ConflictException({
        code: 'WORKLOAD_EXCEEDED',
        message:
          'This import exceeds the default 360-minute capacity. Use the import merge preview to explicitly adjust capacity or pending estimates.',
      });
    const conflict = () =>
      new ConflictException({
        code: 'WEEK_EXISTS',
        message: 'This week is already saved. Existing tasks and progress were preserved.',
        details: [
          {
            field: 'weekId',
            message: 'Choose another week. Replacement and merging are not supported.',
          },
        ],
      });
    if (await this.repository.exists(plan.weekId)) throw conflict();
    try {
      return await applicationWrite(this.connection, async (session) => {
        const record = await this.repository.insert(plan, session);
        await this.achievements.evaluateCurrent(session);
        return record;
      });
    } catch (error) {
      // The unique index remains authoritative if two confirmations pass the existence check together.
      if (error instanceof mongo.MongoServerError && error.code === 11000) throw conflict();
      throw error;
    }
  }

  async updateDescription(id: string, taskId: string, description: string) {
    if (
      !isObjectIdOrHexString(id) ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(taskId) ||
      typeof description !== 'string' ||
      description.trim().length > 2000
    )
      throw new BadRequestException(
        'Use valid plan/task identifiers and up to 2,000 description characters.',
      );
    return applicationWrite(this.connection, async (session) => {
      const plan = await this.repository.updateDescription(id, taskId, description.trim(), session);
      if (!plan) throw new NotFoundException('Weekly plan or task not found.');
      return this.repository.toResponse(plan);
    });
  }

  async preview(input: WeeklyPlanInput): Promise<ImportPreviewDto> {
    const plan = validatePlan(input);
    const exists = await this.repository.exists(plan.weekId);
    const total = (tasks: WeeklyPlanInput['tasks']) => ({
      taskCount: tasks.length,
      estimatedMinutes: tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0),
      potentialXp: tasks.reduce((sum, task) => sum + task.xpReward, 0),
    });
    return {
      plan,
      totals: total(plan.tasks),
      days: calendarDates(plan.startDate).map((date) => ({
        date,
        ...total(plan.tasks.filter((task) => task.date === date)),
      })),
      canImport: !exists && total(plan.tasks).estimatedMinutes <= DEFAULT_WEEKLY_CAPACITY,
      conflicts: exists
        ? [
            {
              code: 'WEEK_EXISTS',
              field: 'weekId',
              message:
                'This week is already saved. Importing it again cannot replace or reset its progress.',
            },
          ]
        : total(plan.tasks).estimatedMinutes > DEFAULT_WEEKLY_CAPACITY
          ? [
              {
                code: 'WORKLOAD_EXCEEDED',
                field: 'tasks',
                message:
                  'Review this import with the planning merge editor and explicitly increase capacity or adjust pending estimates.',
              },
            ]
          : [],
    };
  }
}

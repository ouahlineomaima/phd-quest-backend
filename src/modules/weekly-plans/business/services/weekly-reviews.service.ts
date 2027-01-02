import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, isObjectIdOrHexString } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApplicationClock } from '../../../../common/application-clock';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { requireResearchPermissions } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import { GamificationService } from '../../../gamification/business/services/gamification.service';
import { WeeklyPlansRepository } from '../../persistence/repositories/weekly-plans.repository';
import { WeeklyReviewsRepository } from '../../persistence/repositories/weekly-reviews.repository';
import type {
  WeeklyPlanRecord,
  WeeklyReview,
  WeeklyReviewSummary,
} from '../../persistence/interfaces/weekly-plan.interface';
import { WeeklyReviewCommandDto, WeeklyReflectionsDto } from '../../api/dtos/weekly-review.dto';
import { weeklyPeriod } from './planning-rules';
import { weeklyProgress } from './weekly-progress';
import { workload } from './planning-rules';

const READ = [Permission.PLAN_READ, Permission.GOAL_READ, Permission.PROGRESS_READ];
@Injectable()
export class WeeklyReviewsService {
  constructor(
    private readonly plans: WeeklyPlansRepository,
    private readonly reviews: WeeklyReviewsRepository,
    private readonly gamification: GamificationService,
    private readonly clock: ApplicationClock,
    private readonly writes: ResearchWriteService,
    @InjectConnection() private readonly connection: Connection,
  ) {}
  private async plan(id: string, session: ClientSession, context: ResearchContext) {
    if (!isObjectIdOrHexString(id)) throw new BadRequestException('Invalid weekly plan.');
    const plan = await this.plans.recordById(id, session, context);
    if (!plan) throw new NotFoundException('Weekly plan not found.');
    if (plan.weekId > weeklyPeriod(this.clock.dateAt(this.clock.now())).weekId)
      throw new ConflictException('This week has not started yet.');
    return plan;
  }
  private async summary(
    plan: WeeklyPlanRecord,
    session: ClientSession,
    context: ResearchContext,
  ): Promise<WeeklyReviewSummary> {
    const earnedXp = await this.gamification.earnedForWeek(plan.weekId, session, context);
    const progress = weeklyProgress(plan, earnedXp);
    const counts = await this.reviews.counts(
      plan,
      this.clock.dateAt(this.clock.now()),
      session,
      context,
    );
    return {
      totalTasks: progress.totalTasks,
      completedTasks: progress.completedTasks,
      earnedXp,
      ...counts,
      estimatedMinutes: workload(plan).plannedMinutes,
      actualMinutes: progress.actualRecordedMinutes,
    };
  }
  private async response(plan: WeeklyPlanRecord, session: ClientSession, context: ResearchContext) {
    const review = plan.review;
    return {
      plan: {
        id: plan._id.toString(),
        weekId: plan.weekId,
        title: plan.title,
        startDate: plan.startDate,
        endDate: plan.endDate,
      },
      status: review?.status ?? 'not-started',
      revision: review?.revision ?? 0,
      reflections: review?.reflections ?? new WeeklyReflectionsDto(),
      satisfaction: review?.satisfaction ?? null,
      completedAt: review?.completedAt?.toISOString() ?? null,
      summary: review?.snapshot ?? (await this.summary(plan, session, context)),
    };
  }
  read(id: string, context: ResearchContext) {
    requireResearchPermissions(context, READ);
    return this.connection.transaction(
      async (session) => this.response(await this.plan(id, session, context), session, context),
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
  }
  change(id: string, input: WeeklyReviewCommandDto, context: ResearchContext) {
    const command = plainToInstance(WeeklyReviewCommandDto, input);
    if (validateSync(command, { whitelist: true, forbidNonWhitelisted: true }).length)
      throw new BadRequestException('Check the review fields and try again.');
    return this.writes.runWithoutGamification(
      context,
      [...READ, Permission.PLAN_UPDATE],
      async (session) => {
        const plan = await this.plan(id, session, context),
          previous = plan.review;
        const sameContent =
          previous &&
          previous.satisfaction === command.satisfaction &&
          Object.keys(command.reflections).every(
            (key) =>
              previous.reflections[key as keyof WeeklyReflectionsDto] ===
              command.reflections[key as keyof WeeklyReflectionsDto],
          );
        if (command.action === 'complete' && previous?.status === 'completed') {
          if (sameContent) return this.response(plan, session, context);
          throw new ConflictException(
            'This review is already completed. Reload it to edit your reflection.',
          );
        }
        if ((previous?.revision ?? 0) !== command.revision)
          throw new ConflictException('This review changed. Reload it before saving.');
        if ((command.action === 'edit') !== (previous?.status === 'completed'))
          throw new ConflictException('Reload the review before continuing.');
        const now = this.clock.now();
        const review: WeeklyReview = {
          revision: command.revision + 1,
          status:
            command.action === 'complete' || previous?.status === 'completed'
              ? 'completed'
              : 'draft',
          reflections: command.reflections,
          satisfaction: command.satisfaction,
          createdAt: previous?.createdAt ?? now,
          updatedAt: now,
          completedAt: previous?.completedAt ?? (command.action === 'complete' ? now : null),
          snapshot:
            previous?.snapshot ??
            (command.action === 'complete' ? await this.summary(plan, session, context) : null),
        };
        await this.reviews.save(plan, review, session, context);
        return this.response({ ...plan, review }, session, context);
      },
    );
  }
}

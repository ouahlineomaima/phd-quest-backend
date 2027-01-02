import { Injectable, ConflictException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import {
  researchFilter,
  researchActivityFilter,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WEEKLY_PLAN_MODEL } from '../models/weekly-plan.model';
import type { WeeklyPlanRecord, WeeklyReview } from '../interfaces/weekly-plan.interface';

@Injectable()
export class WeeklyReviewsRepository {
  constructor(
    @InjectModel(WEEKLY_PLAN_MODEL) private readonly plans: Model<WeeklyPlanRecord>,
    @InjectConnection() private readonly connection: Connection,
  ) {}
  async counts(
    plan: WeeklyPlanRecord,
    today: string,
    session: ClientSession,
    context: ResearchContext,
  ) {
    const goals = await this.connection
      .collection('goals')
      .aggregate<{ total: number; validated: number }>(
        [
          { $match: researchFilter(context, { scope: 'weekly', weekId: plan.weekId }) },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              validated: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            },
          },
        ],
        { session, maxTimeMS: 5000 },
      )
      .toArray();
    const activeDays = await this.connection.collection('daily_activity').countDocuments(
      researchActivityFilter(context, {
        date: { $gte: plan.startDate, $lte: today < plan.endDate ? today : plan.endDate },
        taskCompletionCount: { $gt: 0 },
      }),
      { session, maxTimeMS: 5000 },
    );
    return {
      totalGoals: goals[0]?.total ?? 0,
      validatedGoals: goals[0]?.validated ?? 0,
      activeDays,
    };
  }
  async save(
    plan: WeeklyPlanRecord,
    review: WeeklyReview,
    session: ClientSession,
    context: ResearchContext,
  ) {
    requireResearchTransaction(session);
    const result = await this.plans.updateOne(
      researchFilter(context, {
        _id: plan._id,
        ...(plan.review
          ? { 'review.revision': plan.review.revision }
          : { review: { $exists: false } }),
      }),
      { $set: { review, updatedAt: review.updatedAt } },
      { session, timestamps: false },
    );
    if (!result.modifiedCount)
      throw new ConflictException('This review changed. Reload it before saving.');
    if (review.status === 'completed')
      await this.connection.collection('notification_reminders').updateMany(
        {
          userId: context.userId,
          workspaceId: context.workspaceId,
          kind: 'weekly',
          sourceId: plan._id.toString(),
          state: { $in: ['pending', 'processing'] },
        },
        { $set: { state: 'obsolete', leaseToken: null, leaseUntil: null } },
        { session },
      );
  }
}

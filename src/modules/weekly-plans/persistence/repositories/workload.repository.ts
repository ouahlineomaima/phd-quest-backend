import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { researchFilter, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import type { EstimationAccuracy, WeeklyWorkloadTrend } from '../../api/dtos/workload.dto';
import type { WeeklyPlanRecord } from '../interfaces/weekly-plan.interface';
import { WEEKLY_PLAN_MODEL } from '../models/weekly-plan.model';

type Totals = Pick<
  EstimationAccuracy,
  'eligibleTaskCount' | 'eligibleWeekCount' | 'estimatedMinutes' | 'actualMinutes'
>;
export interface WorkloadHistory {
  totals: Totals[];
  trends: WeeklyWorkloadTrend[];
}

// Match the persisted duration domain and exclude non-numeric/non-finite observations.
const actual = (path: string) => ({
  $and: [{ $isNumber: path }, { $gte: [path, 0] }, { $lte: [path, Number.MAX_SAFE_INTEGER] }],
});
const estimate = (path: string) => ({
  $and: [actual(path), { $gt: [path, 0] }, { $lte: [path, 1440] }],
});
const sum = (input: string, field: string) => ({
  $sum: { $map: { input, as: 't', in: '$$t.' + field } },
});

@Injectable()
export class WorkloadRepository {
  constructor(@InjectModel(WEEKLY_PLAN_MODEL) private readonly model: Model<WeeklyPlanRecord>) {}

  async history(
    currentWeekId: string,
    from: string,
    to: string,
    research: ResearchContext,
    session?: ClientSession,
  ): Promise<WorkloadHistory> {
    requireResearchScope(research);
    const query = this.model
      .aggregate<WorkloadHistory>([
        { $match: researchFilter(research, { weekId: { $lt: currentWeekId } }) },
        {
          $project: {
            weekId: 1,
            estimated: {
              $filter: { input: '$tasks', as: 't', cond: estimate('$$t.estimatedMinutes') },
            },
            recorded: { $filter: { input: '$tasks', as: 't', cond: actual('$$t.actualMinutes') } },
            eligible: {
              $filter: {
                input: '$tasks',
                as: 't',
                cond: {
                  $and: [
                    { $eq: ['$$t.status', 'completed'] },
                    estimate('$$t.estimatedMinutes'),
                    actual('$$t.actualMinutes'),
                    { $gt: ['$$t.actualMinutes', 0] },
                  ],
                },
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            weekId: 1,
            estimatedMinutes: sum('$estimated', 'estimatedMinutes'),
            actualMinutes: sum('$recorded', 'actualMinutes'),
            eligibleTaskCount: { $size: '$eligible' },
            pairedEstimatedMinutes: sum('$eligible', 'estimatedMinutes'),
            pairedActualMinutes: sum('$eligible', 'actualMinutes'),
          },
        },
        {
          $facet: {
            totals: [
              {
                $group: {
                  _id: null,
                  eligibleTaskCount: { $sum: '$eligibleTaskCount' },
                  eligibleWeekCount: {
                    $sum: { $cond: [{ $gt: ['$eligibleTaskCount', 0] }, 1, 0] },
                  },
                  estimatedMinutes: { $sum: '$pairedEstimatedMinutes' },
                  actualMinutes: { $sum: '$pairedActualMinutes' },
                },
              },
              { $project: { _id: 0 } },
            ],
            trends: [{ $match: { weekId: { $gte: from, $lte: to } } }, { $sort: { weekId: 1 } }],
          },
        },
      ])
      .option({ maxTimeMS: 5000 });
    if (session) query.session(session);
    return (await query.exec())[0] ?? { totals: [], trends: [] };
  }

  plan(weekId: string, research: ResearchContext, session: ClientSession) {
    return this.model.findOne(researchFilter(research, { weekId })).session(session).lean().exec();
  }
}

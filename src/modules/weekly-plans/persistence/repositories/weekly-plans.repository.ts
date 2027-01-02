import { requireResearchTransaction } from '../../../../database/research-scope';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchFields,
  deferredResearchOperation,
  researchActivityFilter,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { WEEKLY_PLAN_MODEL } from '../models/weekly-plan.model';
import { StoredTask, WeeklyPlanInput, WeeklyPlanRecord } from '../interfaces/weekly-plan.interface';
import { TaskStatus } from '../enums/task.enums';
import { WeeklyPlanResponseDto, WeekSummaryDto } from '../../api/dtos/weekly-plan-response.dto';
import { objectiveDetails, planVersion, workload } from '../../business/services/planning-rules';

@Injectable()
export class WeeklyPlansRepository {
  constructor(@InjectModel(WEEKLY_PLAN_MODEL) private readonly model: Model<WeeklyPlanRecord>) {}

  async exists(weekId: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return !!(await this.model.exists(researchFilter(research, { weekId })));
  }
  async insert(
    input: WeeklyPlanInput,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<WeeklyPlanResponseDto> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const work = async (session: ClientSession) => {
      const [record] = await this.model.create([researchFields(research, input)], { session });
      return this.toResponse(record.toObject());
    };
    return session ? work(session) : deferredResearchOperation();
  }
  async findById(id: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const record = await this.model
      .findOne(researchFilter(research, { _id: id }))
      .lean()
      .exec();
    return record ? this.toResponse(record) : null;
  }
  async list(research: ResearchContext = missingResearchScope()): Promise<WeekSummaryDto[]> {
    requireResearchScope(research);

    const records = await this.model
      .aggregate<{
        _id: WeeklyPlanRecord['_id'];
        weekId: string;
        startDate: string;
        endDate: string;
        title: string;
        taskCount: number;
        estimatedMinutes: number;
        potentialXp: number;
        createdAt: Date;
        updatedAt: Date;
      }>([
        { $match: researchFilter(research) },
        { $sort: { startDate: -1 } },
        {
          $project: {
            weekId: 1,
            startDate: 1,
            endDate: 1,
            title: 1,
            createdAt: 1,
            updatedAt: 1,
            taskCount: { $size: '$tasks' },
            estimatedMinutes: { $sum: '$tasks.estimatedMinutes' },
            potentialXp: { $sum: '$tasks.xpReward' },
          },
        },
      ])
      .exec();
    return records.map(({ _id, createdAt, updatedAt, ...summary }) => ({
      ...summary,
      id: _id.toString(),
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
    }));
  }
  recordById(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model
      .findOne(researchFilter(research, { _id: id }))
      .session(session)
      .lean()
      .exec();
  }
  recordByWeek(
    weekId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model.findOne(researchFilter(research, { weekId })).session(session).lean().exec();
  }
  async focusTaskIds(
    plan: WeeklyPlanRecord,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<Set<string>> {
    requireResearchScope(research);

    if (!plan.tasks.length) return new Set();
    const refs = plan.tasks.map((task) => plan.weekId + ':' + task.id);
    const rows = await this.model.db
      .collection<{ taskRef: string }>('focus_sessions')
      .find(researchActivityFilter(research, { taskRef: { $in: refs } }), {
        session,
        projection: { _id: 0, taskRef: 1 },
      })
      .toArray();
    return new Set(rows.map((row) => row.taskRef.split(':')[1]));
  }
  async savePlanning(
    record: WeeklyPlanRecord,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    await this.model.replaceOne(
      researchFilter(research, { _id: record._id }),
      researchFields(research, { ...record, editVersion: randomUUID() }),
      { session, upsert: true, runValidators: true },
    );
  }
  async removePlanning(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    await this.model.deleteOne(researchFilter(research, { _id: id }), { session });
  }
  updateDescription(
    id: string,
    taskId: string,
    description: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return this.model
      .findOneAndUpdate(
        researchFilter(research, { _id: id, 'tasks.id': taskId }),
        description
          ? { $set: { 'tasks.$.description': description } }
          : { $unset: { 'tasks.$.description': '' } },
        { session, new: true, runValidators: true },
      )
      .lean()
      .exec();
  }
  transition(
    id: string,
    taskId: string,
    from: TaskStatus,
    fields: Partial<
      Pick<StoredTask, 'status' | 'actualMinutes' | 'completedAt' | 'firstCompletedAt'>
    >,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const update = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [`tasks.$.${key}`, value]),
    );
    return this.model
      .findOneAndUpdate(
        researchFilter(research, { _id: id, tasks: { $elemMatch: { id: taskId, status: from } } }),
        { $set: update },
        { session, new: true, runValidators: true },
      )
      .lean()
      .exec();
  }
  toResponse(record: WeeklyPlanRecord): WeeklyPlanResponseDto {
    return {
      reviewStatus: record.review?.status ?? 'not-started',
      editVersion: planVersion(record),
      capacityMinutes: workload(record).capacityMinutes,
      phase: record.phase ?? '',
      theme: record.theme ?? '',
      workload: workload(record),
      objectiveDetails: objectiveDetails(record).map((objective) => ({
        ...objective,
        validatedAt: objective.validatedAt?.toISOString() ?? null,
        firstValidatedAt: objective.firstValidatedAt?.toISOString() ?? null,
      })),
      id: record._id.toString(),
      schemaVersion: record.schemaVersion,
      weekId: record.weekId,
      startDate: record.startDate,
      endDate: record.endDate,
      title: record.title,
      objectives: record.objectives,
      notes: record.notes,
      tasks: record.tasks.map((task) => ({
        id: task.id,
        date: task.date,
        title: task.title,
        description: task.description,
        objectiveId: task.objectiveId,
        estimatedMinutes: task.estimatedMinutes,
        xpReward: task.xpReward,
        priority: task.priority,
        isOptional: task.isOptional,
        deliverable: task.deliverable,
        actualMinutes: task.actualMinutes,
        status: task.status,
        completedAt: task.completedAt?.toISOString() ?? null,
        firstCompletedAt: task.firstCompletedAt?.toISOString() ?? null,
      })),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
